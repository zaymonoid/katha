/**
 * The shared devtools frame: one trigger button and one docked, resizable
 * panel with a tab per devtool. Each devtool mounts its own element as a tab:
 *
 * ```ts
 * import { mountDevtoolsTab } from "@zaymonoid/katha/devtools-shell";
 *
 * const unmount = mountDevtoolsTab({ id: "mine", title: "Mine", element: myElement });
 * ```
 *
 * The first mount creates the frame (`<katha-devtools-shell data-katha-devtools-shell>`
 * on `document.body`); later mounts, from any devtool and in any order, find
 * it by that data attribute. An app may place the element itself to set
 * defaults: `<katha-devtools-shell data-katha-devtools-shell open position="top" button-position="bottom-left">`.
 *
 * A tab's element is moved into the frame and kept there while mounted, so
 * its state survives switching tabs and closing the panel. The frame sets the
 * `active` attribute on it while it is the tab on screen.
 *
 * Which tab is on screen is the frame's katha store ({@linkcode PanelState});
 * open state, the tab last chosen, height and edge persist in `localStorage`.
 * Alt+Shift+D toggles the panel.
 *
 * @module
 */

import { Effect, Fiber } from "effect";
import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  type TemplateResult,
} from "lit";
import { devtoolsTokens } from "./devtools/theme.ts";
import { makeStore, StoreInstrument } from "./makeStore.ts";
import { PACKAGE_NAME } from "./package.ts";
import { createStoreRef } from "./ref.ts";
import type { StoreHandle } from "./types.ts";

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** A devtool's tab. */
export interface DevtoolsTab {
  /** Stable id: the persisted active tab refers to it. */
  readonly id: string;
  readonly title: string;
  /** The tab's content. It fills the panel's body. */
  readonly element: HTMLElement;
  /** Tabs are ordered by `order`, then `id` — never by load order. Default 0. */
  readonly order?: number;
}

/** The frame's store: which mounted tab is on screen. */
export interface PanelState {
  /** The chosen tab's id, mounted or not; `null` shows the first. */
  readonly tab: string | null;
}

export type PanelAction = {
  readonly id: "panel/tabSelected";
  readonly data: { readonly id: string };
};

export const reducePanel = (s: PanelState, a: PanelAction): PanelState | undefined =>
  s.tab === a.data.id ? undefined : { tab: a.data.id };

/** Viewport edge the open panel docks to. */
export type DockPosition = "bottom" | "top";

/** Corner of the viewport the trigger sits in. */
export type ButtonPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";

/** What the frame remembers across reloads. */
export interface ShellPrefs {
  readonly open: boolean;
  /** The tab the user last chose; kept even while that tab isn't mounted. */
  readonly tab: string | null;
  readonly height: number;
  readonly position: DockPosition;
}

export const DEFAULT_PREFS: ShellPrefs = {
  open: false,
  tab: null,
  height: 360,
  position: "bottom",
};

/** The data attribute the frame is found by. */
export const SHELL_ATTRIBUTE = "data-katha-devtools-shell";

const STORAGE_KEY = `${PACKAGE_NAME}/devtools-shell`;
const MIN_HEIGHT = 120;

const POSITIONS: readonly DockPosition[] = ["bottom", "top"];
const BUTTON_POSITIONS: readonly ButtonPosition[] = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
];

/** `value` if it is one of `allowed`, otherwise `fallback`. */
const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** Tabs in display order: by `order`, then `id`. */
export const orderTabs = (tabs: readonly DevtoolsTab[]): DevtoolsTab[] =>
  [...tabs].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id));

/** The tab on screen: the preferred one if mounted, else the first. */
export const activeTab = (
  tabs: readonly DevtoolsTab[],
  preferred: string | null,
): DevtoolsTab | undefined => tabs.find((t) => t.id === preferred) ?? orderTabs(tabs)[0];

/** `height` kept between `MIN_HEIGHT` and the viewport less a margin. */
export const clampHeight = (height: number, viewport: number): number =>
  Math.round(Math.max(MIN_HEIGHT, Math.min(height, viewport - 40)));

/** Prefs from stored JSON over `defaults`, ignoring anything malformed. */
export const parsePrefs = (
  json: string | null,
  defaults: ShellPrefs = DEFAULT_PREFS,
): ShellPrefs => {
  let raw: Record<string, unknown> = {};
  try {
    const parsed = json === null ? null : JSON.parse(json);
    if (parsed && typeof parsed === "object") raw = parsed;
  } catch {
    // fall through to the defaults
  }
  return {
    open: typeof raw.open === "boolean" ? raw.open : defaults.open,
    tab: typeof raw.tab === "string" ? raw.tab : defaults.tab,
    height: typeof raw.height === "number" && raw.height > 0 ? raw.height : defaults.height,
    position: oneOf(POSITIONS, raw.position, defaults.position),
  };
};

/** Alt+Shift+D, matched by physical key so macOS's Option characters don't matter. */
export const isToggleKey = (
  e: Pick<KeyboardEvent, "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "code">,
): boolean => e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyD";

// ---------------------------------------------------------------------------
// Effects: storage and bootstrap
// ---------------------------------------------------------------------------

const viewportHeight = (): number => window.innerHeight || 800;

const readStorage = (key: string): string | null => {
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

const writeStorage = (key: string, prefs: ShellPrefs) => {
  try {
    window.localStorage?.setItem(key, JSON.stringify(prefs));
  } catch {
    // storage full or blocked: prefs just don't persist
  }
};

/**
 * The page's devtools frame: the element marked with `data-katha-devtools-shell`,
 * or a new one appended to `document.body`. Idempotent.
 */
export const ensureDevtoolsShell = (): KathaDevtoolsShell => {
  defineShell();
  const found = document.querySelector(`[${SHELL_ATTRIBUTE}]`);
  if (found) return found as KathaDevtoolsShell;
  const shell = document.createElement("katha-devtools-shell") as KathaDevtoolsShell;
  shell.setAttribute(SHELL_ATTRIBUTE, "");
  document.body.append(shell);
  return shell;
};

/** Mount `tab` in the page's devtools frame, creating the frame if needed. Returns the unmount. */
export const mountDevtoolsTab = (tab: DevtoolsTab): (() => void) =>
  ensureDevtoolsShell().mount(tab);

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * `<katha-devtools-shell>`: the shared frame. Prefer {@linkcode mountDevtoolsTab};
 * the attributes `open`, `position` and `button-position` are defaults that
 * persisted prefs override. `storage-key` sets where those prefs persist, so a
 * second frame keeps its own.
 */
export class KathaDevtoolsShell extends LitElement {
  static properties: PropertyDeclarations = {
    buttonPosition: { attribute: "button-position" },
    _tabs: { state: true },
    _prefs: { state: true },
  };

  /** Corner of the viewport the trigger sits in. Default `bottom-right`. */
  declare buttonPosition: string | null;

  /** Where prefs persist: the `storage-key` attribute (for a second frame), else the default. */
  private get _storageKey(): string {
    return this.getAttribute("storage-key") ?? STORAGE_KEY;
  }

  /**
   * Instrument for the frame's store, to debug it: another debugger's
   * `instrument`. Set it before the frame first renders.
   */
  declare instrument: StoreInstrument | undefined;

  private _panel: StoreHandle<PanelState, PanelAction> | undefined;
  private _panelFiber: Fiber.Fiber<unknown> | undefined;

  declare private _tabs: readonly DevtoolsTab[];
  declare private _prefs: ShellPrefs;

  constructor() {
    super();
    this.buttonPosition = null;
    this._tabs = [];
    this._prefs = DEFAULT_PREFS;
  }

  connectedCallback(): void {
    super.connectedCallback();
    const defaults: ShellPrefs = {
      ...DEFAULT_PREFS,
      open: this.hasAttribute("open"),
      position: oneOf(POSITIONS, this.getAttribute("position"), "bottom"),
    };
    this._prefs = parsePrefs(readStorage(this._storageKey), defaults);
    window.addEventListener("keydown", this._onKey);
    this._startPanel();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this._onKey);
    if (this._panelFiber) Effect.runFork(Fiber.interrupt(this._panelFiber));
    this._panelFiber = undefined;
  }

  /** The store boots a microtask later, so `instrument` can be set on a frame just created. */
  private _startPanel() {
    const initialState: PanelState = { tab: this._prefs.tab };
    const { ref, attach } = createStoreRef<PanelState, PanelAction>(initialState);
    this._panel = ref;
    ref.subscribe(() => this.requestUpdate());
    queueMicrotask(() => {
      if (this._panel !== ref || !this.isConnected) return;
      this._panelFiber = Effect.runFork(
        Effect.scoped(
          Effect.gen(function* () {
            attach(
              yield* makeStore({ initialState, reduce: reducePanel, process: () => Effect.void }),
            );
            yield* Effect.never;
          }),
        ).pipe(Effect.provideService(StoreInstrument, this.instrument ?? ((config) => config))),
      );
    });
  }

  private get _active(): DevtoolsTab | undefined {
    return activeTab(this._tabs, this._panel?.getState().tab ?? null);
  }

  /** Mount `tab`; mounting an id again replaces that tab. Returns the unmount. */
  mount(tab: DevtoolsTab): () => void {
    this._tabs.find((t) => t.id === tab.id)?.element.remove();
    this._tabs = [...this._tabs.filter((t) => t.id !== tab.id), tab];
    this.append(tab.element);
    return () => {
      if (!this._tabs.includes(tab)) return;
      this._tabs = this._tabs.filter((t) => t !== tab);
      tab.element.remove();
    };
  }

  /** Ids of the mounted tabs, in display order. */
  get tabIds(): string[] {
    return orderTabs(this._tabs).map((t) => t.id);
  }

  get open(): boolean {
    return this._prefs.open;
  }

  set open(open: boolean) {
    this._setPrefs({ open });
  }

  /** Show tab `id` (remembered even if it isn't mounted yet). */
  select(id: string): void {
    this._panel?.dispatch({ id: "panel/tabSelected", data: { id } });
    this._setPrefs({ tab: id, open: true });
  }

  private _setPrefs(patch: Partial<ShellPrefs>) {
    this._prefs = { ...this._prefs, ...patch };
    writeStorage(this._storageKey, this._prefs);
  }

  private _onKey = (e: KeyboardEvent) => {
    if (!isToggleKey(e) || this._tabs.length === 0) return;
    e.preventDefault();
    this.open = !this.open;
  };

  /** Drag the panel's inner edge to resize it. */
  private _startResize = (down: PointerEvent) => {
    down.preventDefault();
    const top = this._prefs.position === "top";
    const startY = down.clientY;
    const startHeight = this._prefs.height;
    const move = (e: PointerEvent) => {
      const delta = top ? e.clientY - startY : startY - e.clientY;
      this._prefs = { ...this._prefs, height: clampHeight(startHeight + delta, viewportHeight()) };
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      writeStorage(this._storageKey, this._prefs);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Slot the active tab and flag it; the rest stay in the light DOM, unrendered. */
  protected willUpdate(): void {
    const active = this._active;
    for (const t of this._tabs) {
      const on = t === active;
      if (on) t.element.setAttribute("slot", "active");
      else t.element.removeAttribute("slot");
      t.element.toggleAttribute("active", on && this._prefs.open);
    }
  }

  render(): TemplateResult | typeof nothing {
    if (this._tabs.length === 0) return nothing;
    const { open, position } = this._prefs;
    return open ? this._renderDock(position) : this._renderTrigger();
  }

  private _renderTrigger() {
    const corner = oneOf(BUTTON_POSITIONS, this.buttonPosition, "bottom-right");
    return html`<button
      part="trigger"
      class="trigger ${corner}"
      title="katha devtools (Alt+Shift+D)"
      aria-label="Open katha devtools"
      @click=${() => {
        this.open = true;
      }}
    >क</button>`;
  }

  private _renderDock(position: DockPosition) {
    const tabs = orderTabs(this._tabs);
    const active = this._active;
    const height = clampHeight(this._prefs.height, viewportHeight());
    const other = position === "bottom" ? "top" : "bottom";
    return html`<section part="dock" class="dock ${position}" style="height:${height}px">
      <div class="resize" @pointerdown=${this._startResize}></div>
      <header class="bar">
        <span class="mark">क</span>
        <span class="title">katha <span class="dim">devtools</span></span>
        <nav class="tabs ${tabs.length === 1 ? "single" : ""}" role="tablist">
          ${tabs.map(
            (t) => html`<button
              role="tab"
              class="tab ${t === active ? "active" : ""}"
              aria-selected=${t === active}
              @click=${() => this.select(t.id)}
            >${t.title}</button>`,
          )}
        </nav>
        <span class="grow"></span>
        <button class="icon" title="Dock to the ${other}" @click=${() => this._setPrefs({ position: other })}>
          ${position === "bottom" ? "⤒" : "⤓"}
        </button>
        <button class="icon close" title="Close (Alt+Shift+D)" aria-label="Close devtools" @click=${() => {
          this.open = false;
        }}>×</button>
      </header>
      <div class="content"><slot name="active"></slot></div>
    </section>`;
  }

  static styles: CSSResultGroup = [
    devtoolsTokens,
    css`
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }

    .trigger {
      position: fixed; z-index: 2147483001; width: 40px; height: 40px; border-radius: 50%;
      background: var(--bg); border: 2px solid var(--accent); color: var(--accent);
      box-shadow: 0 4px 16px #0008; display: grid; place-items: center; font-size: 18px;
    }
    .trigger.bottom-right { bottom: 16px; right: 16px; }
    .trigger.bottom-left { bottom: 16px; left: 16px; }
    .trigger.top-right { top: 16px; right: 16px; }
    .trigger.top-left { top: 16px; left: 16px; }

    .dock {
      position: fixed; left: 0; right: 0; z-index: 2147483000; background: var(--bg);
      display: flex; flex-direction: column; box-shadow: 0 0 24px #0006;
    }
    .dock.bottom { bottom: 0; border-top: 1px solid var(--line); }
    .dock.top { top: 0; border-bottom: 1px solid var(--line); flex-direction: column-reverse; }
    .dock.top .bar { border-bottom: none; border-top: 1px solid var(--line); }
    .resize { height: 4px; margin: -2px 0; cursor: ns-resize; position: relative; z-index: 1; }
    .resize:hover { background: var(--accent); }

    .bar {
      display: flex; align-items: center; gap: 4px; padding: 0 8px; flex-shrink: 0;
      background: var(--bg2); border-bottom: 1px solid var(--line);
    }
    .mark { color: var(--accent); font-size: 15px; margin-right: 4px; }
    .title { font-weight: 700; letter-spacing: .02em; margin-right: 10px; white-space: nowrap; }
    .dim { color: var(--dim); }
    .tabs { display: flex; gap: 2px; }
    .tab { padding: 6px 10px; color: var(--dim); border-bottom: 2px solid transparent; }
    .tab:hover { color: var(--fg); }
    .tab.active { color: var(--fg); border-bottom-color: var(--accent); }
    .tabs.single .tab { border-bottom-color: transparent; font-weight: 600; cursor: default; }
    .grow { flex: 1; }
    .icon { width: 24px; height: 24px; border-radius: 4px; color: var(--dim); font-size: 15px; line-height: 1; }
    .icon:hover { color: var(--fg); background: #ffffff10; }
    .close { font-size: 18px; }
    .content { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    ::slotted(*) { flex: 1; min-height: 0; }
  `,
  ];
}

/** Define the element once per page, whichever copy of katha gets there first. */
const defineShell = () => {
  if (!customElements.get("katha-devtools-shell"))
    customElements.define("katha-devtools-shell", KathaDevtoolsShell);
};

defineShell();
