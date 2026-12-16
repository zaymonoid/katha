/**
 * Developer tools panel for inspecting the katha query cache.
 *
 * Register the `<query-devtools>` custom element and set its `store` property
 * to a {@linkcode StoreHandle} whose state includes a `queries` slice.
 *
 * @module
 */

import {
  type CSSResult,
  css,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { repeat } from "lit/directives/repeat.js";
import {
  invalidateQuery,
  type QueriesAction,
  type QueriesState,
  type QueryState,
  type QueryStatus,
} from "./query.ts";
import type { StoreHandle } from "./types.ts";

type Store = StoreHandle<{ queries: QueriesState }, QueriesAction>;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

type Cache = QueriesState["cache"];

/** A selected cache entry, `cache[name][key]`. */
interface Selection {
  name: string;
  key: string;
}

/** The entry `selection` addresses, read as own properties only. */
function entryAt(cache: Cache, selection: Selection): QueryState<unknown> | undefined {
  if (!Object.hasOwn(cache, selection.name)) return undefined;
  const byKey = cache[selection.name];
  return Object.hasOwn(byKey, selection.key) ? byKey[selection.key] : undefined;
}

function allEntries(cache: Cache): QueryState<unknown>[] {
  return Object.values(cache).flatMap((byKey) => Object.values(byKey));
}

function worstStatus(statuses: Iterable<QueryStatus>): QueryStatus {
  let result: QueryStatus = "success";
  for (const s of statuses) {
    if (s === "error") return "error";
    if (s === "loading") result = "loading";
  }
  return result;
}

interface QueryGroup {
  name: string;
  entries: Array<{ key: string; state: QueryState<unknown> }>;
  aggregateStatus: QueryStatus;
}

/** One group per query name — the cache is already nested by name. */
function groupQueries(cache: Cache): QueryGroup[] {
  return Object.entries(cache)
    .map(([name, byKey]) => {
      const entries = Object.entries(byKey).map(([key, state]) => ({ key, state }));
      return { name, entries, aggregateStatus: worstStatus(entries.map((e) => e.state.status)) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Minimal English-only relative time formatter.
 * Covers the same buckets as date-fns `formatDistanceToNow` for devtools use.
 * Adapted from date-fns (MIT) — https://github.com/date-fns/date-fns
 */
function formatDistanceToNow(ts: number): string {
  const seconds = Math.round((Date.now() - ts) / 1000);
  const minutes = Math.round(seconds / 60);
  const hours = Math.round(minutes / 60);
  const days = Math.round(hours / 24);
  const months = Math.round(days / 30);
  const years = Math.round(days / 365.25);

  const past = seconds >= 0;
  const abs = (n: number) => Math.abs(n);

  const label =
    abs(seconds) < 60
      ? "less than a minute"
      : abs(minutes) < 2
        ? "1 minute"
        : abs(minutes) < 45
          ? `${abs(minutes)} minutes`
          : abs(minutes) < 90
            ? "about 1 hour"
            : abs(hours) < 24
              ? `about ${abs(hours)} hours`
              : abs(hours) < 42
                ? "1 day"
                : abs(days) < 30
                  ? `${abs(days)} days`
                  : abs(months) < 2
                    ? "about 1 month"
                    : abs(months) < 12
                      ? `${abs(months)} months`
                      : abs(years) < 2
                        ? "about 1 year"
                        : `about ${abs(years)} years`;

  return past ? `${label} ago` : `in ${label}`;
}

function relativeTime(ts: number | undefined): string {
  if (ts === undefined) return "—";
  return formatDistanceToNow(ts);
}

function absoluteTime(ts: number | undefined): string {
  if (ts === undefined) return "";
  return new Date(ts).toLocaleString();
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

/** Corner of the viewport the toggle button sits in. */
export type QueryDevtoolsButtonPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";

/** Viewport edge the open panel docks to. */
export type QueryDevtoolsPosition = "bottom" | "top";

const BUTTON_POSITIONS: readonly QueryDevtoolsButtonPosition[] = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
];
const POSITIONS: readonly QueryDevtoolsPosition[] = ["bottom", "top"];

/** `value` if it is one of `allowed`, otherwise `fallback`. */
const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Lit custom element (`<query-devtools>`) that renders an interactive panel
 * for inspecting and invalidating cached queries at runtime.
 *
 * Self-contained: renders into its own shadow root with its own styles, so
 * the host page needs no CSS framework. Placement:
 *
 * - `button-position` (`buttonPosition`): the toggle's corner,
 *   `bottom-right` (default), `bottom-left`, `top-right` or `top-left`;
 * - `position`: the edge the panel docks to, `bottom` (default) or `top`.
 *
 * ```html
 * <query-devtools button-position="bottom-left" position="top"></query-devtools>
 * ```
 *
 * While a top-docked panel is open, a top-corner toggle moves just below it,
 * so it doesn't cover the panel's header.
 *
 * Styling hooks: the `--query-devtools-height` custom property (panel height,
 * default `40vh`), and the `trigger` and `panel` CSS parts.
 */
export class QueryDevtools extends LitElement {
  // `static properties` with `declare`d fields rather than decorators, so the
  // module runs as bundled (decorators survive `deno bundle` / esbuild as-is)
  // and class fields don't shadow Lit's reactive accessors.
  static properties: PropertyDeclarations = {
    store: { attribute: false },
    buttonPosition: { attribute: "button-position", reflect: true },
    position: { reflect: true },
    _open: { state: true },
    _selected: { state: true },
    _expandedGroups: { state: true },
    _cache: { state: true },
  };

  /** The store handle whose state has a `queries` slice. */
  declare store: Store | undefined;

  /** Corner of the viewport the toggle button sits in. Default `bottom-right`. */
  declare buttonPosition: QueryDevtoolsButtonPosition;

  /** Viewport edge the open panel docks to. Default `bottom`. */
  declare position: QueryDevtoolsPosition;

  declare private _open: boolean;
  declare private _selected: Selection | null;
  declare private _expandedGroups: Set<string>;
  declare private _cache: Cache;

  constructor() {
    super();
    this.buttonPosition = "bottom-right";
    this.position = "bottom";
    this._open = false;
    this._selected = null;
    this._expandedGroups = new Set();
    this._cache = {};
  }

  private _unsubscribe: (() => void) | undefined;
  private _refreshInterval: ReturnType<typeof setInterval> | undefined;

  connectedCallback() {
    super.connectedCallback();
    this._subscribeToStore();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._cleanup();
  }

  updated(changed: PropertyValues<this>) {
    if (changed.has("store")) {
      this._cleanup();
      this._subscribeToStore();
    }
  }

  private _subscribeToStore() {
    if (!this.store) return;
    this._unsubscribe = this.store.subscribe((s) => {
      this._cache = s.queries.cache;
      if (this._selected && !entryAt(this._cache, this._selected)) {
        this._selected = null;
      }
    });
    this._cache = this.store.getState().queries.cache;
  }

  private _cleanup() {
    this._unsubscribe?.();
    this._unsubscribe = undefined;
    this._stopRefresh();
  }

  private _startRefresh() {
    if (this._refreshInterval) return;
    this._refreshInterval = setInterval(() => {
      this.requestUpdate();
    }, 1000);
  }

  private _stopRefresh() {
    if (this._refreshInterval) {
      clearInterval(this._refreshInterval);
      this._refreshInterval = undefined;
    }
  }

  private _togglePanel() {
    this._open = !this._open;
    if (this._open) {
      this._startRefresh();
    } else {
      this._stopRefresh();
    }
  }

  private _toggleGroup(name: string) {
    const next = new Set(this._expandedGroups);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    this._expandedGroups = next;
  }

  private _select(selection: Selection) {
    this._selected = selection;
  }

  private _invalidateGroup(name: string) {
    this.store?.put(invalidateQuery(name));
  }

  render(): TemplateResult | typeof nothing {
    const entries = allEntries(this._cache);
    const count = entries.length;
    const status = count > 0 ? worstStatus(entries.map((q) => q.status)) : "success";

    return html`
      ${this._renderTrigger(count, status)}
      ${this._open ? this._renderPanel() : nothing}
    `;
  }

  private _renderTrigger(count: number, status: QueryStatus) {
    const corner = oneOf(BUTTON_POSITIONS, this.buttonPosition, "bottom-right");
    const edge = oneOf(POSITIONS, this.position, "bottom");
    const overPanel = this._open && edge === "top" && corner.startsWith("top");
    return html`
      <button
        @click=${this._togglePanel}
        part="trigger"
        class="trigger ${corner} ${status} ${overPanel ? "over-panel" : ""}"
        title="Query Devtools"
        aria-label="Toggle query devtools panel"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <ellipse cx="12" cy="12" rx="10" ry="4"/>
          <path d="M2 12v4c0 2.2 4.5 4 10 4s10-1.8 10-4v-4"/>
          <path d="M2 8v4c0 2.2 4.5 4 10 4s10-1.8 10-4V8"/>
          <ellipse cx="12" cy="8" rx="10" ry="4"/>
        </svg>
        ${count > 0 ? html`<span class="count">${count}</span>` : nothing}
      </button>
    `;
  }

  private _renderPanel() {
    const groups = groupQueries(this._cache);
    const selectedEntry = this._selected ? entryAt(this._cache, this._selected) : undefined;
    const edge = oneOf(POSITIONS, this.position, "bottom");

    return html`
      <div part="panel" class="panel ${edge}">
        <div class="header">
          <div class="title">
            <span class="heading">Query Cache</span>
            <span class="muted">(${allEntries(this._cache).length})</span>
          </div>
          <button @click=${this._togglePanel} class="close" aria-label="Close devtools panel">&times;</button>
        </div>

        <div class="body">
          <div class="list">
            ${
              groups.length === 0
                ? html`<div class="empty">No queries in cache</div>`
                : repeat(
                    groups,
                    (g) => g.name,
                    (g) => this._renderGroup(g),
                  )
            }
          </div>

          <div class="detail">
            ${
              selectedEntry && this._selected
                ? this._renderDetail(this._selected, selectedEntry)
                : html`<div class="hint">Select a query to inspect</div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  private _renderGroup(group: QueryGroup) {
    const expanded = this._expandedGroups.has(group.name);

    return html`
      <div class="group">
        <button @click=${() => this._toggleGroup(group.name)} class="group-row">
          <span class="caret">${expanded ? "▼" : "▶"}</span>
          <span class="dot ${group.aggregateStatus}"></span>
          <span class="name">${group.name}</span>
          <span class="n">${group.entries.length}</span>
        </button>
        ${
          expanded
            ? html`
            <div class="entries">
              ${repeat(
                group.entries,
                (e) => e.key,
                (e) => html`
                  <button
                    @click=${() => this._select({ name: group.name, key: e.key })}
                    class="entry ${this._selected?.name === group.name && this._selected.key === e.key ? "selected" : ""}"
                  >
                    <span class="key">${e.key || "(root)"}</span>
                    <span class="pill ${e.state.status}">${e.state.status}</span>
                    ${e.state.isFetching ? html`<span class="fetching">⟳</span>` : nothing}
                    <span class="ago">${relativeTime(e.state.dataUpdatedAt)}</span>
                  </button>
                `,
              )}
            </div>
          `
            : nothing
        }
      </div>
    `;
  }

  private _renderDetail({ name, key }: Selection, qs: QueryState<unknown>) {
    return html`
      <div class="stack">
        <div class="detail-head">
          <div>
            <div class="detail-name">${name}</div>
            <div class="detail-key">${key || "(root)"}</div>
            <div class="badges">
              <span class="pill ${qs.status}">${qs.status}</span>
              ${qs.isFetching ? html`<span class="fetching">fetching</span>` : nothing}
            </div>
          </div>
          <button @click=${() => this._invalidateGroup(name)} class="invalidate">Invalidate</button>
        </div>

        <div class="facts">
          <span class="muted">Updated</span>
          <span class="value">${relativeTime(qs.dataUpdatedAt)}${qs.dataUpdatedAt ? html` <span class="faint">(${absoluteTime(qs.dataUpdatedAt)})</span>` : nothing}</span>

          ${
            qs.error
              ? html`
              <span class="muted">Error</span>
              <span class="error-text">${qs.error}</span>
            `
              : nothing
          }
        </div>

        <div>
          <div class="label">Data</div>
          <pre class="data">${qs.data !== undefined ? JSON.stringify(qs.data, null, 2) : "undefined"}</pre>
        </div>
      </div>
    `;
  }

  // Tailwind's zinc / emerald / yellow / red palette, so the panel looks as it
  // did when it was styled with Tailwind classes, without the host loading it.
  static styles: CSSResult = css`
    :host {
      --zinc-300: #d4d4d8;
      --zinc-400: #a1a1aa;
      --zinc-500: #71717a;
      --zinc-600: #52525b;
      --zinc-700: #3f3f46;
      --zinc-800: #27272a;
      --zinc-900: #18181b;
      --zinc-950: #09090b;
      --success: #10b981;
      --success-fg: #34d399;
      --loading: #eab308;
      --loading-fg: #facc15;
      --error: #ef4444;
      --error-fg: #f87171;
      --query-devtools-height: 40vh;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    }
    * { box-sizing: border-box; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; text-align: left; }

    .trigger {
      position: fixed; z-index: 2147483001; width: 40px; height: 40px; border-radius: 9999px;
      background: var(--zinc-800); border: 1px solid var(--zinc-700); color: var(--zinc-300);
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1), 0 0 0 2px var(--ring);
      transition: background-color .15s;
    }
    .trigger:hover { background: var(--zinc-700); }
    .trigger.success { --ring: rgb(16 185 129 / .5); }
    .trigger.loading { --ring: rgb(234 179 8 / .5); }
    .trigger.error { --ring: rgb(239 68 68 / .5); }
    .trigger.bottom-right { bottom: 16px; right: 16px; }
    .trigger.bottom-left { bottom: 16px; left: 16px; }
    .trigger.top-right { top: 16px; right: 16px; }
    .trigger.top-left { top: 16px; left: 16px; }
    /* Over an open top-docked panel a top trigger would cover its header:
       it moves to just below the panel instead. */
    .trigger.top-left.over-panel, .trigger.top-right.over-panel { top: calc(var(--query-devtools-height) + 16px); }
    .count {
      position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; padding: 0 4px;
      display: flex; align-items: center; justify-content: center; border-radius: 9999px;
      background: var(--zinc-600); color: #e4e4e7; font-size: 10px; font-weight: 700; line-height: 1;
    }

    .panel {
      position: fixed; left: 0; right: 0; z-index: 2147483000; height: var(--query-devtools-height);
      background: var(--zinc-900); display: flex; flex-direction: column;
      font: 14px/20px var(--mono); color: var(--zinc-300);
    }
    .panel.bottom { bottom: 0; border-top: 1px solid var(--zinc-700); }
    .panel.top { top: 0; border-bottom: 1px solid var(--zinc-700); }

    .header {
      display: flex; align-items: center; justify-content: space-between; flex-shrink: 0;
      padding: 8px 16px; border-bottom: 1px solid var(--zinc-700);
    }
    .title { display: flex; align-items: center; gap: 8px; font-size: 12px; line-height: 16px; }
    .heading { color: #e4e4e7; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; }
    .close { color: var(--zinc-500); font-size: 18px; line-height: 1; transition: color .15s; }
    .close:hover { color: var(--zinc-300); }

    .body { display: flex; flex: 1; overflow: hidden; }
    .list { width: 40%; border-right: 1px solid var(--zinc-700); overflow-y: auto; }
    .detail { width: 60%; overflow-y: auto; padding: 16px; }
    .empty { padding: 16px; color: var(--zinc-500); font-size: 12px; line-height: 16px; }
    .hint { color: var(--zinc-500); font-size: 12px; line-height: 16px; }

    .group { border-bottom: 1px solid var(--zinc-800); }
    .group-row, .entry { width: 100%; display: flex; align-items: center; gap: 8px; transition: background-color .15s; }
    .group-row { padding: 6px 12px; }
    .group-row:hover, .entry.selected { background: var(--zinc-800); }
    .entries { padding-left: 16px; }
    .entry { padding: 4px 12px; }
    .entry:hover { background: rgb(39 39 42 / .5); }
    .caret { color: var(--zinc-500); font-size: 10px; }
    .dot { width: 8px; height: 8px; border-radius: 9999px; flex-shrink: 0; }
    .dot.success { background: var(--success); }
    .dot.loading { background: var(--loading); }
    .dot.error { background: var(--error); }
    .name, .key { font-size: 12px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .name { color: var(--zinc-300); }
    .key { color: var(--zinc-400); flex: 1; }
    .n { color: var(--zinc-600); font-size: 10px; margin-left: auto; }
    .ago { color: var(--zinc-600); font-size: 10px; flex-shrink: 0; }

    .pill { padding: 2px 6px; border-radius: 4px; font-size: 10px; line-height: 14px; font-weight: 500; }
    .pill.success { background: rgb(16 185 129 / .2); color: var(--success-fg); }
    .pill.loading { background: rgb(234 179 8 / .2); color: var(--loading-fg); }
    .pill.error { background: rgb(239 68 68 / .2); color: var(--error-fg); }
    .fetching { font-size: 10px; color: var(--loading-fg); animation: pulse 2s cubic-bezier(.4, 0, .6, 1) infinite; }
    @keyframes pulse { 50% { opacity: .5; } }

    .stack { display: flex; flex-direction: column; gap: 12px; }
    .detail-head { display: flex; align-items: flex-start; justify-content: space-between; }
    .detail-name, .detail-key { font-size: 12px; line-height: 16px; word-break: break-all; }
    .detail-name { color: #e4e4e7; font-weight: 600; }
    .detail-key { color: var(--zinc-400); }
    .badges { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
    .invalidate {
      flex-shrink: 0; padding: 4px 8px; border-radius: 4px; font-size: 10px; line-height: 14px; font-weight: 500;
      background: var(--zinc-700); color: var(--zinc-300); transition: background-color .15s;
    }
    .invalidate:hover { background: var(--zinc-600); }

    .facts { display: grid; grid-template-columns: auto 1fr; column-gap: 12px; row-gap: 4px; font-size: 12px; line-height: 16px; }
    .muted { color: var(--zinc-500); }
    .faint { color: var(--zinc-600); }
    .value { color: var(--zinc-300); }
    .error-text { color: var(--error-fg); word-break: break-all; }
    .label { color: var(--zinc-500); font-size: 10px; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
    .data {
      margin: 0; padding: 12px; border-radius: 4px; background: var(--zinc-950); color: var(--zinc-300);
      font: 12px/16px var(--mono); overflow: auto; max-height: 20vh; white-space: pre-wrap; word-break: break-all;
    }
  `;
}

customElements.define("query-devtools", QueryDevtools);

declare global {
  interface HTMLElementTagNameMap {
    "query-devtools": QueryDevtools;
  }
}
