/**
 * `<katha-devtools>` — a docked debugger panel for a store instrumented with
 * `makeDevtools` from `@zaymonoid/katha/devtools`.
 *
 * ```ts
 * import "@zaymonoid/katha/devtools-panel";
 *
 * const devtools = makeDevtools();
 * // makeStore(devtools.instrument({ initialState, reduce, process })) …
 * const panel = document.createElement("katha-devtools");
 * panel.devtools = devtools.handle;
 * panel.store = appStoreHandle; // optional: enables the dispatch box
 * document.body.append(panel);
 * ```
 *
 * Action log with causal chains, inspector (action, state, diff, trace),
 * time-travel slider with playback, skip / commit / revert / sweep, session
 * export and import, dispatch and state editing. Self-contained: shadow DOM,
 * its own styles. Keyboard while open: ←/→ step, Esc back to live.
 *
 * The panel's UI state is a katha store of its own (`devtools/panel.ts`), and
 * playback is a process on it.
 *
 * @module
 */

import { Effect, Fiber } from "effect";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import {
  type Change,
  type DevtoolsAction,
  type DevtoolsState,
  diffAt,
  formatPath,
  type HandlerRun,
  handlerRuns,
  handlersOf,
  indexOfSeq,
  isSkipped,
  isTravelling,
  type Step,
  stateAtIndex,
  toSession,
  viewedIndex,
  visibleState,
} from "./devtools/history.ts";
import { type DevtoolsHandle, type DispatchTarget, putUnchecked } from "./devtools/instrument.ts";
import {
  type ChainRole,
  chainOf,
  filterSteps,
  flattenTree,
  formatDelta,
  formatDuration,
  type LaneBar,
  labelCounts,
  layoutRuns,
  makePanelProcess,
  makePanelState,
  type PanelAction,
  type PanelState,
  parseAction,
  parseJson,
  parseSession,
  previewValue,
  reducePanel,
  roleIn,
  runDuration,
  runName,
  statusCounts,
  stepLabel,
  type Tab,
  type TraceRow,
  type TreeRow,
  timeWindow,
  traceTree,
} from "./devtools/panel.ts";
import { makeStore } from "./makeStore.ts";
import { createStoreRef } from "./ref.ts";
import type { Action, StoreHandle } from "./types.ts";

type AnyStep = Step<unknown, Action>;

const TABS: readonly { id: Tab; label: string }[] = [
  { id: "action", label: "Action" },
  { id: "state", label: "State" },
  { id: "diff", label: "Diff" },
  { id: "trace", label: "Trace" },
];

const SPEEDS = [100, 250, 400, 800, 1500];

const STATUS_ORDER = ["running", "completed", "failed", "interrupted", "dropped"] as const;
const STATUS_GLYPH: Record<(typeof STATUS_ORDER)[number], string> = {
  running: "◌",
  completed: "✓",
  failed: "✕",
  interrupted: "⊘",
  dropped: "↷",
};

const isTyping = (e: Event): boolean =>
  e
    .composedPath()
    .some(
      (t) =>
        t instanceof HTMLElement &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable),
    );

/**
 * Lit custom element (`<katha-devtools>`): a dockable store debugger. Set
 * `devtools` to `makeDevtools().handle`, and optionally `store` to the app
 * store's handle so actions can be dispatched from the panel.
 */
export class KathaDevtools extends LitElement {
  static properties = {
    devtools: { attribute: false },
    store: { attribute: false },
  };

  /** The debugger handle from `makeDevtools()`. */
  declare devtools: DevtoolsHandle | undefined;

  /** The app store's handle — enables the dispatch box. */
  declare store: DispatchTarget | undefined;

  private _panel: StoreHandle<PanelState, PanelAction> | undefined;
  private _panelFiber: Fiber.Fiber<unknown> | undefined;
  private _panelState: PanelState = makePanelState();
  private _unsubs: (() => void)[] = [];
  private _subscribedTo: DevtoolsHandle | undefined;

  connectedCallback(): void {
    super.connectedCallback();
    if (!this._panel) this._startPanel(makePanelState(this.hasAttribute("open")));
    window.addEventListener("keydown", this._onKey);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this._onKey);
    this._unsubscribeDevtools();
    this._stopPanel();
  }

  protected willUpdate(): void {
    if (this.devtools !== this._subscribedTo) {
      this._unsubscribeDevtools();
      this._subscribedTo = this.devtools;
      const off = this.devtools?.subscribe(() => this.requestUpdate());
      if (off) this._unsubs.push(off);
    }
  }

  /** While live and following, keep the newest step in view. */
  protected updated(): void {
    const h = this.devtools?.getState();
    if (!h || isTravelling(h) || this._panelState.selected !== null) return;
    const rows = this.renderRoot.querySelector(".rows");
    if (rows) rows.scrollTop = rows.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Panel store lifecycle — the effectful edge
  // -------------------------------------------------------------------------

  private _startPanel(initial: PanelState) {
    const { ref, attach } = createStoreRef<PanelState, PanelAction>(initial);
    // Playback reads the debugger through whatever `devtools` is right now.
    const devtools: DevtoolsHandle = {
      getState: () => (this.devtools as DevtoolsHandle).getState(),
      put: (a) => this.devtools?.put(a),
      subscribe: (fn) => this.devtools?.subscribe(fn) ?? (() => {}),
    };
    this._panel = ref;
    this._panelState = initial;
    this._panelFiber = Effect.runFork(
      Effect.scoped(
        Effect.gen(function* () {
          const store = yield* makeStore({
            initialState: initial,
            reduce: reducePanel,
            process: makePanelProcess(devtools),
          });
          attach(store);
          yield* Effect.never;
        }),
      ),
    );
    this._panelUnsub = ref.subscribe((s) => {
      this._panelState = s;
      this.requestUpdate();
    });
  }

  private _panelUnsub: (() => void) | undefined;

  private _stopPanel() {
    this._panelUnsub?.();
    if (this._panelFiber) Effect.runFork(Fiber.interrupt(this._panelFiber));
    this._panel = undefined;
    this._panelFiber = undefined;
  }

  private _unsubscribeDevtools() {
    for (const off of this._unsubs) off();
    this._unsubs = [];
    this._subscribedTo = undefined;
  }

  // -------------------------------------------------------------------------
  // Intents
  // -------------------------------------------------------------------------

  private _ui = (a: PanelAction) => this._panel?.put(a);
  private _dbg = (a: DevtoolsAction<unknown, Action>) => this.devtools?.put(a);

  /** Move the debugger's cursor; the inspector follows it. */
  private _travel = (a: DevtoolsAction<unknown, Action>) => {
    this._ui({ id: "panel/playSet", data: { playing: false } });
    this._ui({ id: "panel/selected", data: { seq: null } });
    this._dbg(a);
  };

  private _onKey = (e: KeyboardEvent) => {
    if (!this._panelState.open || !this.devtools || isTyping(e)) return;
    if (e.key === "ArrowLeft") this._travel({ id: "devtools/stepped", data: { by: -1 } });
    else if (e.key === "ArrowRight") this._travel({ id: "devtools/stepped", data: { by: 1 } });
    else if (e.key === "Escape") this._travel({ id: "devtools/live" });
    else return;
    e.preventDefault();
  };

  private _export(h: DevtoolsState<unknown, Action>) {
    const blob = new Blob([JSON.stringify(toSession(h), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `katha-session-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  }

  private async _import(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const parsed = parseSession<unknown, Action>(await file.text());
    if (!parsed.ok) return this._ui({ id: "panel/errorSet", data: { error: parsed.error } });
    this._ui({ id: "panel/errorSet", data: { error: null } });
    this._ui({ id: "panel/selected", data: { seq: null } });
    this._dbg({ id: "devtools/imported", data: parsed.value });
  }

  private _dispatch() {
    const parsed = parseAction(this._panelState.dispatchText);
    if (!parsed.ok) return this._ui({ id: "panel/errorSet", data: { error: parsed.error } });
    this._ui({ id: "panel/errorSet", data: { error: null } });
    if (this.store) putUnchecked(this.store, parsed.value);
  }

  private _applyState() {
    const parsed = parseJson(this._panelState.stateDraft ?? "");
    if (!parsed.ok) return this._ui({ id: "panel/errorSet", data: { error: parsed.error } });
    this._ui({ id: "panel/stateDraftSet", data: { text: null } });
    this._ui({ id: "panel/selected", data: { seq: null } });
    this._dbg({
      id: "devtools/stateSet",
      data: { state: parsed.value, label: "edited", at: Date.now() },
    });
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  render(): TemplateResult {
    const ui = this._panelState;
    const h = this.devtools?.getState() as DevtoolsState<unknown, Action> | undefined;
    return html`
      <button
        class="fab ${h && isTravelling(h) ? "travelling" : ""}"
        @click=${() => this._ui({ id: "panel/toggled" })}
        title="katha devtools"
        aria-label="Toggle katha devtools"
      >
        <span class="fab-mark">क</span>
        ${h?.steps.length ? html`<span class="fab-count">${h.steps.length}</span>` : nothing}
      </button>
      ${ui.open ? this._renderDock(ui, h) : nothing}
    `;
  }

  private _renderDock(ui: PanelState, h: DevtoolsState<unknown, Action> | undefined) {
    if (!h)
      return html`<section class="dock"><div class="empty">Set <code>devtools</code> to <code>makeDevtools().handle</code>.</div></section>`;
    const viewed = viewedIndex(h);
    const selectedSeq = ui.selected ?? h.steps[viewed]?.seq ?? null;
    const selectedIndex = selectedSeq === null ? -1 : indexOfSeq(h, selectedSeq);
    const chain = selectedSeq !== null ? chainOf(h, selectedSeq) : undefined;
    return html`
      <section class="dock" part="dock">
        ${this._renderToolbar(h)} ${this._renderSlider(ui, h, viewed)}
        ${this._renderLanes(h, selectedSeq)}
        ${ui.error ? html`<div class="error" @click=${() => this._ui({ id: "panel/errorSet", data: { error: null } })}>${ui.error} <span class="dim">(click to dismiss)</span></div>` : nothing}
        <div class="body">
          <div class="log">${this._renderLog(ui, h, selectedSeq, viewed, chain)}</div>
          <div class="inspector">
            ${
              selectedIndex < 0
                ? html`<div class="empty">No steps yet — interact with the app.</div>`
                : this._renderInspector(ui, h, selectedIndex)
            }
          </div>
        </div>
      </section>
    `;
  }

  private _renderToolbar(h: DevtoolsState<unknown, Action>) {
    const travelling = isTravelling(h);
    return html`
      <header class="toolbar">
        <span class="title">katha <span class="dim">devtools</span></span>
        <button
          class="rec ${h.recording ? "on" : ""}"
          title=${h.recording ? "Pause recording" : "Resume recording"}
          @click=${() => this._dbg({ id: "devtools/recordingSet", data: { recording: !h.recording } })}
        >${h.recording ? "● Recording" : "❚❚ Paused"}</button>
        <span class="sep"></span>
        <button title="Make the viewed state the new base and clear history" ?disabled=${h.steps.length === 0} @click=${() => this._dbg({ id: "devtools/committed" })}>Commit</button>
        <button title="Drop all steps, back to the base state" ?disabled=${h.steps.length === 0} @click=${() => this._dbg({ id: "devtools/reverted" })}>Revert</button>
        <button title="Remove skipped steps" ?disabled=${h.skipped.length === 0} @click=${() => this._dbg({ id: "devtools/swept" })}>Sweep${h.skipped.length ? ` (${h.skipped.length})` : ""}</button>
        <span class="sep"></span>
        <button title="Download the session as JSON" @click=${() => this._export(h)}>Export</button>
        <label class="btn" title="Load a session JSON">Import<input type="file" accept="application/json,.json" hidden @change=${this._import}></label>
        <span class="grow"></span>
        ${
          travelling
            ? html`<span class="badge travel">⏪ travelling at #${h.cursor}</span>
              <button class="primary" title="Back to live (Esc)" @click=${() => this._travel({ id: "devtools/live" })}>Go live</button>`
            : html`<span class="badge live">● live</span>`
        }
        <button class="close" aria-label="Close devtools" @click=${() => this._ui({ id: "panel/toggled" })}>×</button>
      </header>
    `;
  }

  private _renderSlider(ui: PanelState, h: DevtoolsState<unknown, Action>, viewed: number) {
    const n = h.steps.length;
    const atStart = viewed <= 0;
    const atEnd = viewed >= n - 1;
    return html`
      <div class="slider">
        <button title="First step" ?disabled=${n === 0 || atStart} @click=${() => this._travel({ id: "devtools/jumped", data: { seq: h.steps[0].seq } })}>⏮</button>
        <button title="Step back (←)" ?disabled=${n === 0 || atStart} @click=${() => this._travel({ id: "devtools/stepped", data: { by: -1 } })}>◀</button>
        <button
          class="play ${ui.playing ? "on" : ""}"
          title=${ui.playing ? "Pause playback" : "Play from the start"}
          ?disabled=${n < 2}
          @click=${() => this._ui({ id: "panel/playSet", data: { playing: !ui.playing } })}
        >${ui.playing ? "❚❚" : "▶"}</button>
        <button title="Step forward (→)" ?disabled=${n === 0 || atEnd} @click=${() => this._travel({ id: "devtools/stepped", data: { by: 1 } })}>▶︎|</button>
        <button title="Live (Esc)" ?disabled=${!isTravelling(h)} @click=${() => this._travel({ id: "devtools/live" })}>⏭</button>
        <div class="track">
          <input
            type="range"
            min="0"
            max=${Math.max(0, n - 1)}
            .value=${String(Math.max(0, viewed))}
            ?disabled=${n === 0}
            @input=${(e: Event) => {
              const i = Number((e.target as HTMLInputElement).value);
              if (h.steps[i])
                this._travel({ id: "devtools/jumped", data: { seq: h.steps[i].seq } });
            }}
          />
          <div class="ticks">
            ${h.steps.map(
              (s, i) =>
                html`<span
                  class="tick ${s.kind === "set" ? "set" : s.source} ${isSkipped(h, s.seq) ? "skipped" : ""} ${i === viewed ? "here" : ""}"
                  style="left:${n < 2 ? 0 : (i / (n - 1)) * 100}%"
                ></span>`,
            )}
          </div>
        </div>
        <span class="pos">${n === 0 ? "0 / 0" : `${viewed + 1} / ${n}`}</span>
        <select title="Playback speed" @change=${(e: Event) => this._ui({ id: "panel/speedSet", data: { ms: Number((e.target as HTMLSelectElement).value) } })}>
          ${SPEEDS.map((ms) => html`<option value=${ms} ?selected=${ms === ui.speed}>${ms}ms</option>`)}
        </select>
      </div>
    `;
  }

  private _renderLog(
    ui: PanelState,
    h: DevtoolsState<unknown, Action>,
    selectedSeq: number | null,
    viewed: number,
    chain: ReturnType<typeof chainOf> | undefined,
  ) {
    const steps = filterSteps(h.steps, ui.filter, ui.hidden);
    const prevAt = new Map(h.steps.map((s, i) => [s.seq, h.steps[i - 1]?.at]));
    const viewedSeq = h.steps[viewed]?.seq;
    const runsBySeq = new Map<number, HandlerRun[]>();
    for (const r of handlerRuns(h)) {
      if (r.triggerSeq !== undefined)
        runsBySeq.set(r.triggerSeq, [...(runsBySeq.get(r.triggerSeq) ?? []), r]);
    }
    return html`
      <div class="filters">
        <input
          type="search"
          placeholder="Filter actions…"
          .value=${ui.filter}
          @input=${(e: Event) => this._ui({ id: "panel/filterSet", data: { text: (e.target as HTMLInputElement).value } })}
        />
        <div class="chips">
          ${labelCounts(h.steps).map(
            ({ label, count }) =>
              html`<button
                class="chip ${ui.hidden.includes(label) ? "off" : ""}"
                title=${ui.hidden.includes(label) ? `Show ${label}` : `Hide ${label}`}
                @click=${() => this._ui({ id: "panel/labelToggled", data: { label } })}
              >${label} <span class="dim">${count}</span></button>`,
          )}
        </div>
      </div>
      <ol class="rows">
        ${repeat(
          steps,
          (s) => s.seq,
          (s) =>
            this._renderRow(
              h,
              s,
              roleIn(chain, selectedSeq, s.seq),
              s.seq === viewedSeq && isTravelling(h),
              prevAt.get(s.seq),
              runsBySeq.get(s.seq) ?? [],
            ),
        )}
        ${steps.length === 0 ? html`<li class="empty">${h.steps.length ? "Nothing matches the filter." : "No actions recorded yet."}</li>` : nothing}
      </ol>
      ${this._renderDispatch(ui)}
    `;
  }

  private _renderRow(
    h: DevtoolsState<unknown, Action>,
    s: AnyStep,
    role: ChainRole,
    isCursor: boolean,
    prevAt: number | undefined,
    runs: readonly HandlerRun[],
  ) {
    const skipped = isSkipped(h, s.seq);
    return html`
      <li
        class="row ${role} ${s.kind} ${skipped ? "skipped" : ""} ${isCursor ? "cursor" : ""}"
        @click=${() => this._ui({ id: "panel/selected", data: { seq: s.seq } })}
      >
        <span class="seq">#${s.seq}</span>
        <span class="label">${stepLabel(s)}</span>
        ${
          s.kind === "action"
            ? html`<span class="src ${s.source}" title=${s.source === "process" ? "Put by a process" : "Put through the store handle"}>${s.source === "process" ? "saga" : "ui"}</span>`
            : html`<span class="src set">${s.label === "paused" ? "paused" : "set"}</span>`
        }
        ${
          s.kind === "action" && s.cause !== undefined
            ? html`<a
                class="cause"
                title="Caused by #${s.cause} — select it"
                @click=${(e: Event) => {
                  e.stopPropagation();
                  this._ui({ id: "panel/selected", data: { seq: s.cause ?? null } });
                }}
              >← #${s.cause}</a>`
            : nothing
        }
        <span class="grow"></span>
        ${this._renderRunMarks(runs)}
        <span class="row-actions">
          <button title="Jump to this step" @click=${(e: Event) => {
            e.stopPropagation();
            this._ui({ id: "panel/playSet", data: { playing: false } });
            this._dbg({ id: "devtools/jumped", data: { seq: s.seq } });
          }}>Jump</button>
          <button title=${skipped ? "Unskip" : "Skip — replay history without it"} @click=${(
            e: Event,
          ) => {
            e.stopPropagation();
            this._dbg({ id: "devtools/skipToggled", data: { seq: s.seq } });
          }}>${skipped ? "Unskip" : "Skip"}</button>
        </span>
        <span class="time" title=${new Date(s.at).toLocaleTimeString()}>${formatDelta(s.at, prevAt)}</span>
      </li>
    `;
  }

  private _renderDispatch(ui: PanelState) {
    const disabled = !this.store;
    return html`
      <form
        class="dispatch"
        @submit=${(e: Event) => {
          e.preventDefault();
          this._dispatch();
        }}
      >
        <input
          class="mono"
          placeholder='{ "id": "todos/added", "data": "…" }'
          title=${disabled ? "Set the panel's `store` property to dispatch" : "Action JSON to put into the app store"}
          ?disabled=${disabled}
          .value=${ui.dispatchText}
          @input=${(e: Event) => this._ui({ id: "panel/dispatchTextSet", data: { text: (e.target as HTMLInputElement).value } })}
        />
        <button type="submit" class="primary" ?disabled=${disabled}>Dispatch</button>
      </form>
    `;
  }

  private _renderInspector(ui: PanelState, h: DevtoolsState<unknown, Action>, index: number) {
    const step = h.steps[index] as AnyStep;
    const skipped = isSkipped(h, step.seq);
    return html`
      <div class="insp-head">
        <span class="seq">#${step.seq}</span>
        <span class="label">${stepLabel(step)}</span>
        ${skipped ? html`<span class="badge skip">skipped</span>` : nothing}
        ${ui.selected === null ? html`<span class="dim">following cursor</span>` : nothing}
        <span class="grow"></span>
        <button @click=${() => this._dbg({ id: "devtools/jumped", data: { seq: step.seq } })}>Jump</button>
        <button @click=${() => this._dbg({ id: "devtools/skipToggled", data: { seq: step.seq } })}>${skipped ? "Unskip" : "Skip"}</button>
      </div>
      <nav class="tabs">
        ${TABS.map(
          (t) =>
            html`<button class="tab ${ui.tab === t.id ? "active" : ""}" @click=${() => this._ui({ id: "panel/tabSet", data: { tab: t.id } })}>${t.label}</button>`,
        )}
      </nav>
      <div class="tab-body">${this._renderTab(ui, h, index, step)}</div>
    `;
  }

  private _renderTab(
    ui: PanelState,
    h: DevtoolsState<unknown, Action>,
    index: number,
    step: AnyStep,
  ) {
    const toggled = new Set(ui.toggled);
    switch (ui.tab) {
      case "action":
        return step.kind === "action"
          ? this._renderTree(step.action, toggled, 2)
          : html`<div class="note">State set by hand — <b>${step.label}</b>${step.count ? html`, standing for ${step.count} actions reduced while recording was paused` : nothing}.</div>
              ${this._renderTree(step.state, toggled, 1)}`;
      case "state":
        if (ui.stateDraft !== null) return this._renderStateEditor(ui);
        return html`
          <div class="tab-tools">
            <span class="dim">State after #${step.seq}</span>
            <span class="grow"></span>
            <button
              title="Edit the visible state as JSON"
              @click=${() => this._ui({ id: "panel/stateDraftSet", data: { text: JSON.stringify(visibleState(h), null, 2) } })}
            >Edit state</button>
          </div>
          ${this._renderTree(stateAtIndex(h, index), toggled, 1)}
        `;
      case "diff":
        return this._renderDiff(diffAt(h, index));
      case "trace":
        return html`${this._renderTrace(traceTree(h, step.seq))}
          ${this._renderHandlers(handlersOf(h, step.seq), h)}`;
    }
  }

  private _renderTree(value: unknown, toggled: ReadonlySet<string>, autoDepth: number) {
    return html`<div class="tree mono">
      ${repeat(
        flattenTree(value, toggled, autoDepth),
        (r) => r.key,
        (r) => this._renderTreeRow(r),
      )}
    </div>`;
  }

  private _renderTreeRow(r: TreeRow) {
    return html`<div class="node" style="padding-left:${r.depth * 14 + 4}px">
      ${
        r.expandable && r.depth > 0
          ? html`<button class="caret" @click=${() => this._ui({ id: "panel/nodeToggled", data: { key: r.key } })}>${r.expanded ? "▾" : "▸"}</button>`
          : html`<span class="caret"></span>`
      }
      ${r.name !== null ? html`<span class="key">${r.name}</span><span class="dim">: </span>` : nothing}
      <span class="v ${r.kind}">${r.expanded ? (r.kind === "array" ? `Array(${r.preview.slice(6, -1)})` : "{…}") : r.preview}</span>
    </div>`;
  }

  private _renderDiff(changes: readonly Change[]) {
    if (changes.length === 0) return html`<div class="empty">No state change.</div>`;
    return html`<div class="diff mono">
      ${changes.map(
        (c) => html`<div class="change ${c.kind}">
          <span class="path">${formatPath(c.path)}</span>
          ${c.kind !== "added" ? html`<span class="before">${previewValue(c.before, 80)}</span>` : nothing}
          ${c.kind === "changed" ? html`<span class="dim">→</span>` : nothing}
          ${c.kind !== "removed" ? html`<span class="after">${previewValue(c.after, 80)}</span>` : nothing}
          <span class="kind">${c.kind}</span>
        </div>`,
      )}
    </div>`;
  }

  private _renderTrace(rows: readonly TraceRow[]) {
    if (rows.length <= 1)
      return html`<div class="empty">No causal chain — nothing caused this step and it caused nothing.</div>`;
    return html`<div class="trace mono">
      ${rows.map(
        (r) => html`<div
          class="trace-row ${r.role}"
          style="padding-left:${r.depth * 18 + 6}px"
          @click=${() => this._ui({ id: "panel/selected", data: { seq: r.seq } })}
        >
          ${r.depth > 0 ? html`<span class="dim">└─</span>` : nothing}
          <span class="seq">#${r.seq}</span>
          <span class="label">${r.label}</span>
          <span class="src ${r.source}">${r.source === "process" ? "saga" : r.source === "handle" ? "ui" : "set"}</span>
        </div>`,
      )}
    </div>`;
  }

  /** Compact per-step marks: how the handlers this step triggered fared. */
  private _renderRunMarks(runs: readonly HandlerRun[]) {
    if (runs.length === 0) return nothing;
    const counts = statusCounts(runs);
    return html`<span class="marks" title=${runs.map((r) => `${runName(r)} — ${r.status}`).join("\n")}>
      ${STATUS_ORDER.filter((st) => counts[st]).map(
        (st) =>
          html`<span class="mark ${st}">${STATUS_GLYPH[st]}${(counts[st] ?? 0) > 1 ? counts[st] : ""}</span>`,
      )}
    </span>`;
  }

  /** The process monitor: every handler run on a timeline, one lane per overlap. */
  private _renderLanes(h: DevtoolsState<unknown, Action>, selectedSeq: number | null) {
    const runs = handlerRuns(h);
    const win = timeWindow(h, runs);
    if (!win || runs.length === 0) return nothing;
    const bars = layoutRuns(runs, win.t0, win.t1);
    const lanes = Math.max(...bars.map((b) => b.lane)) + 1;
    const shown = Math.min(lanes, 6);
    return html`<div class="lanes" title="Process timeline — each bar is a handler run">
      <span class="lanes-label">processes</span>
      <div class="lane-track" style="height:${shown * 7 + 2}px">
        ${bars.filter((b) => b.lane < shown).map((b) => this._renderBar(b, win.t1, selectedSeq))}
      </div>
      <span class="lanes-legend">
        ${STATUS_ORDER.map((st) => html`<span class="mark ${st}">${STATUS_GLYPH[st]} ${st}</span>`)}
      </span>
    </div>`;
  }

  private _renderBar(b: LaneBar, now: number, selectedSeq: number | null) {
    const r = b.run;
    const label = `${runName(r)} ← ${r.trigger.id}${r.triggerSeq !== undefined ? ` #${r.triggerSeq}` : ""} — ${r.status} (${formatDuration(runDuration(r, now))})`;
    return html`<span
      class="bar ${r.status} ${r.triggerSeq === selectedSeq ? "sel" : ""}"
      style="left:${b.left * 100}%;width:max(3px, ${b.width * 100}%);top:${b.lane * 7 + 1}px"
      title=${label}
      @click=${() => r.triggerSeq !== undefined && this._ui({ id: "panel/selected", data: { seq: r.triggerSeq } })}
    ></span>`;
  }

  private _renderHandlers(runs: readonly HandlerRun[], h: DevtoolsState<unknown, Action>) {
    if (runs.length === 0) return nothing;
    const now = timeWindow(h, runs)?.t1 ?? Date.now();
    return html`<div class="handlers">
      <div class="dim section">Handlers this step triggered</div>
      ${runs.map(
        (r) => html`<div class="handler">
          <span class="mark ${r.status}">${STATUS_GLYPH[r.status]}</span>
          <span class="kind">${r.kind}</span>
          ${r.label !== undefined ? html`<span class="label">${r.label}</span>` : nothing}
          <span class="status ${r.status}">${r.status}</span>
          <span class="grow"></span>
          <span class="time">${r.status === "dropped" ? "—" : formatDuration(runDuration(r, now))}</span>
        </div>`,
      )}
    </div>`;
  }

  private _renderStateEditor(ui: PanelState) {
    return html`
      <div class="tab-tools">
        <span class="dim">Edit the visible state — applying it forks history here.</span>
        <span class="grow"></span>
        <button @click=${() => this._ui({ id: "panel/stateDraftSet", data: { text: null } })}>Cancel</button>
        <button class="primary" @click=${() => this._applyState()}>Apply</button>
      </div>
      <textarea
        class="mono editor"
        spellcheck="false"
        .value=${ui.stateDraft ?? ""}
        @input=${(e: Event) => this._ui({ id: "panel/stateDraftSet", data: { text: (e.target as HTMLTextAreaElement).value } })}
      ></textarea>
    `;
  }

  static styles = css`
    :host {
      --bg: #16181d;
      --bg2: #1d2027;
      --bg3: #262a33;
      --line: #2f3440;
      --fg: #d7dae0;
      --dim: #7d8590;
      --accent: #7aa2f7;
      --green: #9ece6a;
      --red: #f7768e;
      --amber: #e0af68;
      --purple: #bb9af7;
      --cyan: #7dcfff;
      font: 12px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      color: var(--fg);
    }
    * { box-sizing: border-box; }
    .mono, .seq, .time, code, .tree, .diff, .trace { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
    .dim { color: var(--dim); }
    .grow { flex: 1; }
    button, .btn {
      font: inherit; color: var(--fg); background: var(--bg3); border: 1px solid var(--line);
      border-radius: 4px; padding: 2px 8px; cursor: pointer; white-space: nowrap;
    }
    button:hover:not(:disabled), .btn:hover { border-color: var(--accent); }
    button:disabled { opacity: .4; cursor: default; }
    button.primary { background: #2b3a5c; border-color: #3d5287; }
    input, select, textarea {
      font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line);
      border-radius: 4px; padding: 3px 6px;
    }
    input:focus, textarea:focus, select:focus { outline: none; border-color: var(--accent); }

    .fab {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483001; width: 40px; height: 40px;
      border-radius: 50%; padding: 0; background: var(--bg); border: 2px solid var(--accent);
      box-shadow: 0 4px 16px #0008; display: grid; place-items: center;
    }
    .fab.travelling { border-color: var(--amber); }
    .fab-mark { font-size: 18px; color: var(--accent); }
    .fab-count {
      position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; border-radius: 9px;
      background: var(--accent); color: var(--bg); font-size: 10px; font-weight: 700; padding: 0 4px;
      display: grid; place-items: center;
    }

    .dock {
      position: fixed; left: 0; right: 0; bottom: 0; height: 46vh; min-height: 280px; z-index: 2147483000;
      background: var(--bg); border-top: 1px solid var(--line); box-shadow: 0 -8px 24px #0006;
      display: flex; flex-direction: column;
    }
    .toolbar, .slider {
      display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-bottom: 1px solid var(--line);
      background: var(--bg2);
    }
    .title { font-weight: 700; letter-spacing: .02em; margin-right: 6px; }
    .sep { width: 1px; align-self: stretch; background: var(--line); margin: 0 2px; }
    .rec.on { color: var(--red); }
    .close { border: none; background: none; font-size: 18px; line-height: 1; margin-right: 44px; }
    .badge { font-size: 11px; padding: 1px 7px; border-radius: 9px; }
    .badge.live { color: var(--green); background: #9ece6a1a; }
    .badge.travel { color: var(--amber); background: #e0af681f; }
    .badge.skip { color: var(--dim); background: var(--bg3); }

    .slider { background: var(--bg); }
    .slider .play.on { color: var(--amber); border-color: var(--amber); }
    .track { position: relative; flex: 1; height: 26px; margin: 0 6px; }
    .track input { position: absolute; inset: 0 0 auto 0; width: 100%; margin: 0; padding: 0; height: 16px; border: none; background: none; accent-color: var(--accent); }
    .ticks { position: absolute; left: 7px; right: 7px; bottom: 0; height: 8px; }
    .tick { position: absolute; width: 2px; height: 8px; margin-left: -1px; background: var(--accent); opacity: .7; border-radius: 1px; }
    .tick.process { background: var(--purple); }
    .tick.set { background: var(--amber); }
    .tick.skipped { background: var(--dim); opacity: .35; }
    .tick.here { height: 10px; top: -2px; opacity: 1; background: var(--fg); }
    .pos { font-family: ui-monospace, Menlo, monospace; color: var(--dim); min-width: 64px; text-align: right; }

    .error { background: #f7768e22; color: var(--red); padding: 4px 10px; cursor: pointer; border-bottom: 1px solid var(--line); }
    .body { flex: 1; display: grid; grid-template-columns: minmax(320px, 44%) 1fr; min-height: 0; }
    .log { display: flex; flex-direction: column; border-right: 1px solid var(--line); min-height: 0; }
    .filters { padding: 6px 8px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 5px; }
    .filters input { width: 100%; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip { font-size: 11px; padding: 0 6px; border-radius: 9px; }
    .chip.off { opacity: .45; text-decoration: line-through; }
    .rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1; }
    .row {
      display: flex; align-items: center; gap: 6px; padding: 3px 8px; border-left: 3px solid transparent;
      border-bottom: 1px solid #ffffff08; cursor: pointer; white-space: nowrap;
    }
    .row:hover { background: var(--bg2); }
    .row.selected { background: #7aa2f726; border-left-color: var(--accent); }
    .row.ancestor { background: #e0af6814; border-left-color: var(--amber); }
    .row.effect { background: #bb9af714; border-left-color: var(--purple); }
    .row.cursor .seq { color: var(--amber); }
    .row.cursor::after { content: "◀ viewing"; color: var(--amber); font-size: 10px; }
    .row.set .label { color: var(--amber); font-style: italic; }
    .row.skipped .label, .row.skipped .seq { text-decoration: line-through; opacity: .5; }
    .seq { color: var(--dim); min-width: 30px; }
    .label { overflow: hidden; text-overflow: ellipsis; }
    .src { font-size: 10px; padding: 0 5px; border-radius: 3px; border: 1px solid; }
    .src.handle { color: var(--cyan); border-color: #7dcfff55; }
    .src.process { color: var(--purple); border-color: #bb9af755; }
    .src.set { color: var(--amber); border-color: #e0af6855; }
    .cause { color: var(--amber); font-size: 11px; cursor: pointer; }
    .cause:hover { text-decoration: underline; }
    .time { color: var(--dim); font-size: 11px; min-width: 52px; text-align: right; }
    .row-actions { display: none; gap: 4px; }
    .row-actions button { font-size: 10px; padding: 0 5px; }
    .row:hover .row-actions, .row.selected .row-actions { display: flex; }
    .dispatch { display: flex; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--line); }
    .dispatch input { flex: 1; }

    .inspector { display: flex; flex-direction: column; min-height: 0; }
    .insp-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
    .insp-head .label { font-weight: 600; }
    .tabs { display: flex; gap: 2px; padding: 0 8px; border-bottom: 1px solid var(--line); }
    .tab { border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; padding: 5px 10px; color: var(--dim); }
    .tab.active { color: var(--fg); border-bottom-color: var(--accent); }
    .tab-body { flex: 1; overflow: auto; padding: 8px 10px; }
    .tab-tools { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
    .note { color: var(--dim); margin-bottom: 6px; }
    .empty { color: var(--dim); padding: 12px; }

    .node { display: flex; align-items: baseline; gap: 2px; white-space: nowrap; line-height: 1.6; }
    .caret { width: 14px; border: none; background: none; padding: 0; color: var(--dim); display: inline-block; text-align: center; }
    .key { color: var(--cyan); }
    .v.string { color: var(--green); }
    .v.number { color: var(--amber); }
    .v.boolean, .v.null { color: var(--purple); }
    .v.object, .v.array { color: var(--dim); }

    .change { display: flex; align-items: baseline; gap: 8px; padding: 2px 6px; border-left: 3px solid; margin-bottom: 2px; white-space: nowrap; }
    .change.added { border-color: var(--green); background: #9ece6a10; }
    .change.removed { border-color: var(--red); background: #f7768e10; }
    .change.changed { border-color: var(--amber); background: #e0af6810; }
    .path { color: var(--cyan); }
    .before { color: var(--red); text-decoration: line-through; opacity: .85; }
    .after { color: var(--green); }
    .change .kind { margin-left: auto; color: var(--dim); font-size: 10px; text-transform: uppercase; }

    .trace-row { display: flex; align-items: center; gap: 6px; padding: 2px 6px; cursor: pointer; border-left: 3px solid transparent; }
    .trace-row:hover { background: var(--bg2); }
    .trace-row.selected { background: #7aa2f726; border-left-color: var(--accent); }
    .trace-row.ancestor { border-left-color: var(--amber); }
    .trace-row.effect { border-left-color: var(--purple); }
    .marks { display: inline-flex; gap: 3px; font-size: 11px; }
    .mark.running, .bar.running, .status.running { color: var(--accent); }
    .mark.completed, .status.completed { color: var(--green); }
    .mark.failed, .status.failed { color: var(--red); }
    .mark.interrupted, .status.interrupted { color: var(--amber); }
    .mark.dropped, .status.dropped { color: var(--dim); }
    .lanes { display: flex; align-items: center; gap: 8px; padding: 3px 10px; border-bottom: 1px solid var(--line); background: var(--bg); }
    .lanes-label { color: var(--dim); font-size: 10px; text-transform: uppercase; letter-spacing: .06em; min-width: 66px; }
    .lane-track { position: relative; flex: 1; margin: 0 6px; }
    .lanes-legend { display: flex; gap: 8px; font-size: 10px; }
    .bar { position: absolute; height: 5px; border-radius: 3px; cursor: pointer; opacity: .85; }
    .bar.running { background: var(--accent); animation: pulse 1s infinite alternate; }
    .bar.completed { background: var(--green); }
    .bar.failed { background: var(--red); }
    .bar.interrupted { background: repeating-linear-gradient(45deg, var(--amber) 0 3px, #e0af6855 3px 6px); }
    .bar.dropped { background: var(--dim); }
    .bar.sel { outline: 1px solid var(--fg); opacity: 1; }
    @keyframes pulse { from { opacity: .5; } to { opacity: 1; } }
    .handlers { margin-top: 12px; }
    .section { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 4px; }
    .handler { display: flex; align-items: center; gap: 8px; padding: 2px 6px; border-bottom: 1px solid #ffffff08; }
    .handler .kind { font-family: ui-monospace, Menlo, monospace; }
    .handler .label { font-family: ui-monospace, Menlo, monospace; color: var(--dim); }
    .editor { width: 100%; height: calc(100% - 34px); min-height: 140px; resize: none; }
  `;
}

if (!customElements.get("katha-devtools")) customElements.define("katha-devtools", KathaDevtools);

declare global {
  interface HTMLElementTagNameMap {
    "katha-devtools": KathaDevtools;
  }
}
