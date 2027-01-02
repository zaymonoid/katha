/**
 * The query inspector: a devtool for the katha query cache, one tab of the
 * devtools shell (`@zaymonoid/katha/devtools-shell`):
 *
 * ```ts
 * import { makeQueryInspector } from "@zaymonoid/katha/query-inspector";
 * import { mountDevtool } from "@zaymonoid/katha/devtools-shell";
 *
 * mountDevtool(makeQueryInspector({ store })); // a StoreHandle whose state has a `queries` slice
 * ```
 *
 * The `<katha-query-inspector>` element is the tab's content and can also be placed
 * anywhere on its own: it fills its container.
 *
 * @module
 */

import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { Devtool } from "./devtools/devtool.ts";
import { jsonTreeStyles, renderJsonTree } from "./devtools/json-tree.ts";
import { devtoolsControls, devtoolsTokens } from "./devtools/theme.ts";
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

/** `n` with its noun: `1 entry`, `2 entries`. */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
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
// Component
// ---------------------------------------------------------------------------

/**
 * Lit custom element (`<katha-query-inspector>`) that renders an interactive view
 * for inspecting and invalidating cached queries at runtime.
 *
 * Self-contained: renders into its own shadow root with its own styles and
 * fills its container. Relative times tick while `active` is set — the
 * devtools shell sets it while the tab is on screen. CSS part: `root`.
 */
export class KathaQueryInspector extends LitElement {
  // `static properties` with `declare`d fields rather than decorators, so the
  // module runs as bundled (decorators survive `deno bundle` / esbuild as-is)
  // and class fields don't shadow Lit's reactive accessors.
  static properties: PropertyDeclarations = {
    store: { attribute: false },
    active: { type: Boolean },
    _selected: { state: true },
    _expandedGroups: { state: true },
    _cache: { state: true },
    _toggled: { state: true },
  };

  /** The store handle whose state has a `queries` slice. */
  declare store: Store | undefined;

  /** On screen: relative times tick. Set by the devtools shell. */
  declare active: boolean;

  declare private _selected: Selection | null;
  declare private _expandedGroups: Set<string>;
  declare private _cache: Cache;
  /** JSON nodes of the selected entry's data flipped from their default. */
  declare private _toggled: ReadonlySet<string>;

  constructor() {
    super();
    this.active = false;
    this._selected = null;
    this._expandedGroups = new Set();
    this._cache = {};
    this._toggled = new Set();
  }

  private _unsubscribe: (() => void) | undefined;
  private _refreshInterval: ReturnType<typeof setInterval> | undefined;

  connectedCallback() {
    super.connectedCallback();
    this._subscribeToStore();
    if (this.active) this._startRefresh();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._cleanup();
  }

  updated(changed: PropertyValues<this>) {
    // Out of the page, nothing would stop these; `connectedCallback` starts them.
    if (!this.isConnected) return;
    if (changed.has("store")) {
      this._cleanup();
      this._subscribeToStore();
    }
    if (changed.has("active") || changed.has("store")) {
      if (this.active) this._startRefresh();
      else this._stopRefresh();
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

  private _toggleGroup(name: string) {
    const next = new Set(this._expandedGroups);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    this._expandedGroups = next;
  }

  private _select(selection: Selection) {
    this._selected = selection;
    this._toggled = new Set();
  }

  private _toggleNode(key: string) {
    const next = new Set(this._toggled);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this._toggled = next;
  }

  private _invalidateGroup(name: string) {
    this.store?.dispatch(invalidateQuery(name));
  }

  render(): TemplateResult {
    return this._renderCache();
  }

  private _renderCache() {
    const groups = groupQueries(this._cache);
    const selectedEntry = this._selected ? entryAt(this._cache, this._selected) : undefined;

    return html`
      <div part="root" class="root">
        <div class="toolbar">
          <span class="heading">Query cache</span>
          <span class="count dim">${count(allEntries(this._cache).length, "entry", "entries")} · ${count(groups.length, "query", "queries")}</span>
        </div>

        <div class="body">
          <ul class="rows">
            ${
              groups.length === 0
                ? html`<li class="empty">No queries in cache</li>`
                : repeat(
                    groups,
                    (g) => g.name,
                    (g) => this._renderGroup(g),
                  )
            }
          </ul>

          <div class="inspector">
            ${
              selectedEntry && this._selected
                ? this._renderDetail(this._selected, selectedEntry)
                : html`<div class="empty">Select a query to inspect</div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  private _renderGroup(group: QueryGroup) {
    const expanded = this._expandedGroups.has(group.name);

    return html`
      <li class="row group" @click=${() => this._toggleGroup(group.name)}>
        <span class="caret">${expanded ? "▾" : "▸"}</span>
        <span class="dot ${group.aggregateStatus}"></span>
        <span class="name mono">${group.name}</span>
        <span class="grow"></span>
        <span class="dim">${group.entries.length}</span>
      </li>
      ${
        expanded
          ? repeat(
              group.entries,
              (e) => e.key,
              (e) => html`
                <li
                  @click=${() => this._select({ name: group.name, key: e.key })}
                  class="row entry ${this._selected?.name === group.name && this._selected.key === e.key ? "selected" : ""}"
                >
                  <span class="name mono">${e.key || "(root)"}</span>
                  <span class="badge ${e.state.status}">${e.state.status}</span>
                  ${e.state.isFetching ? html`<span class="badge fetching">fetching</span>` : nothing}
                  <span class="grow"></span>
                  <span class="time">${relativeTime(e.state.dataUpdatedAt)}</span>
                </li>
              `,
            )
          : nothing
      }
    `;
  }

  private _renderDetail({ name, key }: Selection, qs: QueryState<unknown>) {
    return html`
      <div class="insp-head">
        <span class="label mono">${name}</span>
        <span class="entry-key dim mono">${key || "(root)"}</span>
        <span class="badge ${qs.status}">${qs.status}</span>
        ${qs.isFetching ? html`<span class="badge fetching">fetching</span>` : nothing}
        <span class="grow"></span>
        <button class="invalidate" @click=${() => this._invalidateGroup(name)}>Invalidate</button>
      </div>

      <div class="insp-body">
        <div class="facts">
          <span class="dim">Updated</span>
          <span>${relativeTime(qs.dataUpdatedAt)}${qs.dataUpdatedAt ? html` <span class="dim">(${absoluteTime(qs.dataUpdatedAt)})</span>` : nothing}</span>
          ${
            qs.error
              ? html`
              <span class="dim">Error</span>
              <span class="error-text mono">${qs.error}</span>
            `
              : nothing
          }
        </div>

        <div class="section dim">Data</div>
        ${
          qs.data !== undefined
            ? renderJsonTree(qs.data, this._toggled, 2, (k) => this._toggleNode(k))
            : html`<div class="dim mono">undefined</div>`
        }
      </div>
    `;
  }

  static styles: CSSResultGroup = [
    devtoolsTokens,
    devtoolsControls,
    jsonTreeStyles,
    css`
      :host { display: block; height: 100%; container-type: inline-size; }
      .root { height: 100%; background: var(--bg); display: flex; flex-direction: column; }

      .toolbar {
        display: flex; align-items: center; gap: 8px; padding: 5px 10px; min-height: 34px;
        border-bottom: 1px solid var(--line); background: var(--bg2);
      }
      .heading { font-weight: 600; }

      .body { flex: 1; display: grid; grid-template-columns: minmax(320px, 44%) 1fr; min-height: 0; }
      .rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; border-right: 1px solid var(--line); }
      .row {
        display: flex; align-items: center; gap: 6px; padding: 3px 8px; border-left: 3px solid transparent;
        border-bottom: 1px solid #ffffff08; cursor: pointer; white-space: nowrap;
      }
      .row:hover { background: var(--bg2); }
      .row.selected { background: #7aa2f726; border-left-color: var(--accent); }
      .row.entry { padding-left: 30px; }
      .caret { width: 14px; color: var(--dim); text-align: center; }
      .dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
      .dot.success { background: var(--green); }
      .dot.loading { background: var(--amber); }
      .dot.error { background: var(--red); }
      .name { overflow: hidden; text-overflow: ellipsis; }
      .time { color: var(--dim); font-size: 11px; flex-shrink: 0; }

      .badge { font-size: 11px; padding: 0 7px; border-radius: 9px; }
      .badge.success { color: var(--green); background: #9ece6a1a; }
      .badge.loading { color: var(--amber); background: #e0af681f; }
      .badge.error { color: var(--red); background: #f7768e22; }
      .badge.fetching { color: var(--accent); background: #7aa2f71f; animation: pulse 1s infinite alternate; }
      @keyframes pulse { from { opacity: .5; } to { opacity: 1; } }

      .inspector { display: flex; flex-direction: column; min-height: 0; }
      .insp-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
      .insp-head .label { font-weight: 600; }
      .insp-body { flex: 1; overflow: auto; padding: 8px 10px; }
      .facts { display: grid; grid-template-columns: auto 1fr; column-gap: 12px; row-gap: 2px; margin-bottom: 12px; }
      .error-text { color: var(--red); word-break: break-all; }
      .section { font-size: 10px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 4px; }
      .empty { color: var(--dim); padding: 12px; }

      /* Too narrow for two columns: the inspector goes below the list. */
      @container (max-width: 672px) {
        .body { grid-template: minmax(100px, 1fr) minmax(140px, 1fr) / minmax(0, 1fr); overflow-y: auto; }
        .rows { border-right: 0; }
        .inspector { border-top: 2px solid var(--line); }
      }
    `,
  ];
}

if (!customElements.get("katha-query-inspector"))
  customElements.define("katha-query-inspector", KathaQueryInspector);

/** Options for {@linkcode makeQueryInspector}. */
export interface QueryInspectorOptions {
  /** The store handle whose state has a `queries` slice. */
  readonly store: Store;
}

/** The query inspector for `store`, as a devtool: mount it with `mountDevtool`. */
export const makeQueryInspector = ({ store }: QueryInspectorOptions): Devtool => ({
  id: "katha-query-inspector",
  title: "Query inspector",
  order: 10,
  load: () => {
    const element = document.createElement("katha-query-inspector") as KathaQueryInspector;
    element.store = store;
    return element;
  },
});
