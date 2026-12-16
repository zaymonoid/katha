/**
 * The debugger panel's model — pure helpers and the panel's own UI store.
 *
 * `<katha-devtools>` (see `devtools-panel.ts`) only renders and forwards
 * events. What it shows is computed here: the filtered log, causal chains, the
 * trace tree, flattened state trees, labels. Its UI state (selection, filter,
 * tab, expanded nodes, drafts, playback) is a katha store, and playback is a
 * process on it.
 *
 * @module
 */

import { Effect } from "effect";
import { takeLatest } from "../combinators.ts";
import type { Action, Process, StoreHandle } from "../types.ts";
import {
  type DevtoolsAction,
  type DevtoolsState,
  type HandlerRun,
  type HandlerStatus,
  indexOfSeq,
  type Path,
  type Session,
  type Step,
  viewedIndex,
} from "./history.ts";

// ---------------------------------------------------------------------------
// Steps & the log
// ---------------------------------------------------------------------------

/** What a log row is called: the action's id, or a set step's label. */
export const stepLabel = <S, A extends Action>(step: Step<S, A>): string =>
  step.kind === "action"
    ? step.action.id
    : step.count > 0
      ? `${step.label} (${step.count} actions)`
      : step.label;

/** Distinct labels in the log, in first-seen order, with counts. */
export const labelCounts = <S, A extends Action>(
  steps: readonly Step<S, A>[],
): { label: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const s of steps) {
    const key = s.kind === "action" ? s.action.id : s.label;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count }));
};

/** A group of labels sharing a `/`-segment prefix, offered as `prefix*`. */
export interface LabelGroup {
  /** The shared prefix, ending in `/` — `todos/` for `todos/*`. */
  readonly prefix: string;
  /** Its members, in first-seen order. */
  readonly labels: readonly string[];
}

/** The `prefix*` pattern a group is shown, hidden and filtered by. */
export const groupPattern = (g: LabelGroup): string => `${g.prefix}*`;

/**
 * Whether a hidden-list entry covers a label: the label itself, or a
 * `prefix/*` pattern the label starts with.
 */
export const labelMatches = (entry: string, label: string): boolean =>
  entry.endsWith("/*") ? label.startsWith(entry.slice(0, -1)) : entry === label;

/** Whether any entry of `hidden` covers `label`. */
export const isLabelHidden = (hidden: readonly string[], label: string): boolean =>
  hidden.some((e) => labelMatches(e, label));

/**
 * Groups of labels that share a prefix on `/` boundaries, in first-seen order:
 * `todos/added` and `todos/toggled` give `todos/*`. Each group is the longest
 * prefix for its members — `a/b/c/x` and `a/b/c/y` give only `a/b/c/*`, not
 * `a/*` — but a shorter prefix that covers more labels is its own group, so
 * `katha/query/started`, `katha/query/success` and `katha/mutation/started`
 * give `katha/query/*` and `katha/*`.
 */
export const labelGroups = (labels: readonly string[]): LabelGroup[] => {
  const distinct = [...new Set(labels)];
  const members = new Map<string, string[]>();
  for (const label of distinct) {
    const segments = label.split("/");
    for (let n = 1; n < segments.length; n++) {
      const prefix = `${segments.slice(0, n).join("/")}/`;
      members.set(prefix, [...(members.get(prefix) ?? []), label]);
    }
  }
  const groups = [...members]
    .filter(([, ls]) => ls.length >= 2)
    .map(([prefix, ls]) => ({ prefix, labels: ls }));
  // Drop a prefix when a longer one covers exactly the same labels.
  return groups.filter(
    (g) =>
      !groups.some(
        (o) =>
          o.prefix.length > g.prefix.length &&
          o.prefix.startsWith(g.prefix) &&
          o.labels.length === g.labels.length,
      ),
  );
};

const safeJson = (v: unknown): string => {
  try {
    return JSON.stringify(v) ?? "";
  } catch {
    return "";
  }
};

/**
 * The steps a log shows: those whose label isn't hidden (by name or a
 * `prefix/*` pattern) and that match the text filter — case-insensitively, on
 * the label or the action's JSON. A filter ending in `/*` keeps just the
 * labels under that prefix.
 */
export const filterSteps = <S, A extends Action>(
  steps: readonly Step<S, A>[],
  text: string,
  hidden: readonly string[] = [],
): Step<S, A>[] => {
  const needle = text.trim().toLowerCase();
  return steps.filter((s) => {
    const key = s.kind === "action" ? s.action.id : s.label;
    if (isLabelHidden(hidden, key)) return false;
    if (!needle) return true;
    if (needle.endsWith("/*")) return labelMatches(needle, key.toLowerCase());
    if (key.toLowerCase().includes(needle)) return true;
    return s.kind === "action" && safeJson(s.action).toLowerCase().includes(needle);
  });
};

/** `seq`'s causes, nearest first — the action that put it, what put that, … */
export const ancestorsOf = <S, A extends Action>(h: DevtoolsState<S, A>, seq: number): number[] => {
  const bySeq = new Map(h.steps.map((s) => [s.seq, s]));
  const out: number[] = [];
  let step = bySeq.get(seq);
  while (step?.kind === "action" && step.cause !== undefined && !out.includes(step.cause)) {
    out.push(step.cause);
    step = bySeq.get(step.cause);
  }
  return out;
};

/** Every step a step's causal chain touches, relative to it. */
export interface Chain {
  readonly ancestors: readonly number[];
  readonly effects: readonly number[];
}

export const chainOf = <S, A extends Action>(h: DevtoolsState<S, A>, seq: number): Chain => {
  const effects: number[] = [];
  const frontier = [seq];
  while (frontier.length > 0) {
    const parent = frontier.shift();
    for (const s of h.steps) {
      if (s.kind === "action" && s.cause === parent && !effects.includes(s.seq)) {
        effects.push(s.seq);
        frontier.push(s.seq);
      }
    }
  }
  return { ancestors: ancestorsOf(h, seq), effects };
};

/** How a log row relates to the selected step. */
export type ChainRole = "selected" | "ancestor" | "effect" | "none";

export const roleIn = (
  chain: Chain | undefined,
  selected: number | null,
  seq: number,
): ChainRole =>
  seq === selected
    ? "selected"
    : chain?.ancestors.includes(seq)
      ? "ancestor"
      : chain?.effects.includes(seq)
        ? "effect"
        : "none";

/** One line of the trace tree. */
export interface TraceRow {
  readonly seq: number;
  readonly label: string;
  readonly depth: number;
  readonly source: "handle" | "process" | "set";
  readonly role: ChainRole;
}

/**
 * The causal tree `seq` belongs to, from its root trigger down, depth-first —
 * trigger → what its handlers put → what theirs put → …
 */
export const traceTree = <S, A extends Action>(h: DevtoolsState<S, A>, seq: number): TraceRow[] => {
  if (indexOfSeq(h, seq) < 0) return [];
  const ancestors = ancestorsOf(h, seq);
  const root = ancestors.at(-1) ?? seq;
  const chain = chainOf(h, seq);
  const children = new Map<number, Step<S, A>[]>();
  for (const s of h.steps) {
    if (s.kind === "action" && s.cause !== undefined) {
      children.set(s.cause, [...(children.get(s.cause) ?? []), s]);
    }
  }
  const bySeq = new Map(h.steps.map((s) => [s.seq, s]));
  const out: TraceRow[] = [];
  const visit = (step: Step<S, A>, depth: number) => {
    out.push({
      seq: step.seq,
      label: stepLabel(step),
      depth,
      source: step.kind === "action" ? step.source : "set",
      role: roleIn(chain, seq, step.seq),
    });
    for (const c of children.get(step.seq) ?? []) visit(c, depth + 1);
  };
  const rootStep = bySeq.get(root);
  if (rootStep) visit(rootStep, 0);
  return out;
};

// ---------------------------------------------------------------------------
// Handler runs — the process monitor
// ---------------------------------------------------------------------------

/** Runs per status, for a step's badge: only the statuses that occur. */
export const statusCounts = (
  runs: readonly HandlerRun[],
): Partial<Record<HandlerStatus, number>> => {
  const out: Partial<Record<HandlerStatus, number>> = {};
  for (const r of runs) out[r.status] = (out[r.status] ?? 0) + 1;
  return out;
};

/** A run's name: its kind, and what it is for when it says (`query tt-user:1`). */
export const runName = (run: HandlerRun): string =>
  run.label === undefined ? run.kind : `${run.kind} ${run.label}`;

/** How long a run took, or has taken by `now`. */
export const runDuration = (run: HandlerRun, now: number): number =>
  (run.endedAt ?? now) - run.startedAt;

/** A run placed on the process timeline: a lane, and a span in [0, 1]. */
export interface LaneBar {
  readonly run: HandlerRun;
  readonly lane: number;
  readonly left: number;
  readonly width: number;
}

/**
 * Lay runs out on a timeline from `t0` to `t1`: each in the first lane free
 * when it starts, so overlapping runs — a takeLatest and the one it cancelled —
 * sit on separate lanes. Running runs extend to `t1`.
 */
export const layoutRuns = (runs: readonly HandlerRun[], t0: number, t1: number): LaneBar[] => {
  const span = Math.max(1, t1 - t0);
  const laneEnds: number[] = [];
  return [...runs]
    .sort((a, b) => a.startedAt - b.startedAt || a.id - b.id)
    .map((run) => {
      const end = run.endedAt ?? t1;
      let lane = laneEnds.findIndex((e) => e < run.startedAt);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = end;
      return {
        run,
        lane,
        left: (run.startedAt - t0) / span,
        width: Math.max(0, end - run.startedAt) / span,
      };
    });
};

/** The time window a log and its runs cover. */
export const timeWindow = <S, A extends Action>(
  h: DevtoolsState<S, A>,
  runs: readonly HandlerRun[],
): { t0: number; t1: number } | undefined => {
  const times = [
    ...h.steps.map((s) => s.at),
    ...runs.flatMap((r) => [r.startedAt, r.endedAt ?? r.startedAt]),
  ];
  return times.length === 0 ? undefined : { t0: Math.min(...times), t1: Math.max(...times) };
};

// ---------------------------------------------------------------------------
// The log's scroll
// ---------------------------------------------------------------------------

/**
 * Where a scroll container must scroll to bring a row fully into view, or
 * `undefined` when the row is already fully visible. Row and view are given
 * in the container's content coordinates (`offsetTop`, `scrollTop`); the row
 * moves the least distance, landing at the nearest edge.
 */
export const revealScroll = (
  rowTop: number,
  rowHeight: number,
  viewTop: number,
  viewHeight: number,
): number | undefined =>
  rowTop < viewTop
    ? rowTop
    : rowTop + rowHeight > viewTop + viewHeight
      ? Math.min(rowTop, rowTop + rowHeight - viewHeight)
      : undefined;

// ---------------------------------------------------------------------------
// Value trees
// ---------------------------------------------------------------------------

/** Key for a node in a value tree, stable across renders. */
export const pathKey = (path: Path): string => JSON.stringify(path);

/** One visible line of a collapsible value tree. */
export interface TreeRow {
  readonly key: string;
  readonly path: Path;
  readonly depth: number;
  /** Property name or index; `null` for the root. */
  readonly name: string | number | null;
  readonly kind: "object" | "array" | "string" | "number" | "boolean" | "null" | "other";
  /** One-line rendering: the value itself, or a summary of a container. */
  readonly preview: string;
  readonly expandable: boolean;
  readonly expanded: boolean;
}

const kindOf = (v: unknown): TreeRow["kind"] => {
  if (Array.isArray(v)) return "array";
  if (v === null) return "null";
  const t = typeof v;
  return t === "object" || t === "string" || t === "number" || t === "boolean" ? t : "other";
};

/** A short, single-line rendering of any value. */
export const previewValue = (v: unknown, max = 60): string => {
  const kind = kindOf(v);
  const text =
    kind === "array"
      ? `Array(${(v as unknown[]).length})`
      : kind === "object"
        ? `{${Object.keys(v as object).join(", ")}}`
        : kind === "string"
          ? JSON.stringify(v)
          : String(v);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/**
 * Flatten `value` into the rows a collapsible tree shows, given the keys of
 * the expanded nodes. The root is always expanded and always a row; with
 * `autoDepth`, containers shallower than it are expanded unless collapsed.
 */
export const flattenTree = (
  value: unknown,
  toggled: ReadonlySet<string>,
  autoDepth = 1,
): TreeRow[] => {
  const out: TreeRow[] = [];
  const visit = (v: unknown, path: Path, name: string | number | null) => {
    const kind = kindOf(v);
    const key = pathKey(path);
    const expandable =
      (kind === "object" || kind === "array") && Object.keys(v as object).length > 0;
    // Toggling flips the default: open nodes close, closed ones open.
    const byDefault = path.length === 0 || path.length < autoDepth;
    const expanded = expandable && (path.length === 0 || byDefault !== toggled.has(key));
    out.push({
      key,
      path,
      depth: path.length,
      name,
      kind,
      preview: previewValue(v),
      expandable,
      expanded,
    });
    if (!expanded) return;
    const entries: [string | number, unknown][] = Array.isArray(v)
      ? v.map((c, i) => [i, c])
      : Object.entries(v as Record<string, unknown>);
    for (const [k, c] of entries) visit(c, [...path, k], k);
  };
  visit(value, [], null);
  return out;
};

// ---------------------------------------------------------------------------
// Formatting & parsing
// ---------------------------------------------------------------------------

/** A duration, compactly: `12ms`, `1.25s`, `2m 05s`. */
export const formatDuration = (ms: number): string => {
  const abs = Math.max(0, Math.round(ms));
  if (abs < 1000) return `${abs}ms`;
  if (abs < 60_000) return `${(abs / 1000).toFixed(2)}s`;
  const m = Math.floor(abs / 60_000);
  const s = Math.floor((abs % 60_000) / 1000);
  return `${m}m ${String(s).padStart(2, "0")}s`;
};

/** `+Δ` since the previous step; empty for the first. */
export const formatDelta = (at: number, prevAt: number | undefined): string =>
  prevAt === undefined ? "" : `+${formatDuration(at - prevAt)}`;

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export const parseJson = (text: string): Parsed<unknown> => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

/** Parse a typed-in action: JSON with a string `id`. */
export const parseAction = (text: string): Parsed<Action> => {
  const parsed = parseJson(text);
  if (!parsed.ok) return parsed;
  const v = parsed.value;
  return typeof v === "object" && v !== null && typeof (v as Action).id === "string"
    ? { ok: true, value: v as Action }
    : { ok: false, error: 'An action is an object with a string "id"' };
};

/** Parse an exported session file. */
export const parseSession = <S, A extends Action>(text: string): Parsed<Session<S, A>> => {
  const parsed = parseJson(text);
  if (!parsed.ok) return parsed;
  const v = parsed.value as Partial<Session<S, A>> | null;
  return v && v.version === 1 && Array.isArray(v.steps)
    ? { ok: true, value: v as Session<S, A> }
    : { ok: false, error: "Not a katha devtools session (version 1)" };
};

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

/**
 * What one playback tick does: start from the first step when live, step
 * forward while travelling, and stop once the cursor has caught up.
 */
export const playbackTick = <S, A extends Action>(
  h: DevtoolsState<S, A>,
  starting: boolean,
): DevtoolsAction<S, A> | "stop" => {
  if (h.steps.length < 2) return "stop";
  if (h.cursor === null)
    return starting ? { id: "devtools/jumped", data: { seq: h.steps[0].seq } } : "stop";
  return viewedIndex(h) >= h.steps.length - 1
    ? "stop"
    : { id: "devtools/stepped", data: { by: 1 } };
};

// ---------------------------------------------------------------------------
// The log/inspector split
// ---------------------------------------------------------------------------

/** Narrowest the action log can be dragged, in px. */
export const MIN_LOG_WIDTH = 240;
/** Narrowest the drag leaves the inspector, in px. */
export const MIN_INSPECTOR_WIDTH = 280;

/**
 * A dragged log width kept between `MIN_LOG_WIDTH` and what leaves the
 * inspector `MIN_INSPECTOR_WIDTH` of `total`; the log's minimum wins when
 * both can't fit.
 */
export const clampLogWidth = (width: number, total: number): number =>
  Math.round(Math.max(MIN_LOG_WIDTH, Math.min(width, total - MIN_INSPECTOR_WIDTH)));

/**
 * The body grid's columns: the log at its dragged width (or 44% when never
 * dragged), then the inspector. The log re-clamps as the panel narrows, and
 * the inspector's track has a 0 minimum so wide content scrolls inside it
 * rather than pushing the split.
 */
export const splitColumns = (logWidth: number | null): string =>
  logWidth === null
    ? "minmax(320px, 44%) minmax(0, 1fr)"
    : `minmax(${MIN_LOG_WIDTH}px, min(${Math.round(logWidth)}px, 100% - ${MIN_INSPECTOR_WIDTH}px)) minmax(0, 1fr)`;

/** A stored log width, or `null` (the default split) when absent or malformed. */
export const parseLogWidth = (raw: string | null): number | null => {
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// ---------------------------------------------------------------------------
// The panel's own store
// ---------------------------------------------------------------------------

export type Tab = "action" | "state" | "diff" | "trace";

export interface PanelState {
  /** On screen: the devtools frame shows this tab. */
  readonly open: boolean;
  /** Step being inspected; `null` follows the debugger's cursor. */
  readonly selected: number | null;
  /**
   * Whether the log scrolls the inspected step into view when it changes.
   * Off after picking a row in the log itself, so the list doesn't jump.
   */
  readonly reveal: boolean;
  readonly filter: string;
  /** Labels hidden from the log, and `prefix/*` patterns hiding whole groups. */
  readonly hidden: readonly string[];
  readonly tab: Tab;
  /** Tree nodes toggled away from their default, by `pathKey`. */
  readonly toggled: readonly string[];
  readonly playing: boolean;
  /** Ms between playback steps. */
  readonly speed: number;
  readonly dispatchText: string;
  readonly error: string | null;
  /** The log column's dragged width in px; `null` is the default split. */
  readonly logWidth: number | null;
}

export const makePanelState = (open = false, logWidth: number | null = null): PanelState => ({
  open,
  selected: null,
  reveal: true,
  filter: "",
  hidden: [],
  tab: "action",
  toggled: [],
  playing: false,
  speed: 400,
  dispatchText: '{ "id": "" }',
  error: null,
  logWidth,
});

export type PanelAction =
  | { readonly id: "panel/openSet"; readonly data: { readonly open: boolean } }
  | {
      readonly id: "panel/selected";
      /** `fromLog`: picked from the log's own rows, so the log keeps its scroll. */
      readonly data: { readonly seq: number | null; readonly fromLog?: boolean };
    }
  | { readonly id: "panel/filterSet"; readonly data: { readonly text: string } }
  | { readonly id: "panel/labelToggled"; readonly data: { readonly label: string } }
  | { readonly id: "panel/tabSet"; readonly data: { readonly tab: Tab } }
  | { readonly id: "panel/nodeToggled"; readonly data: { readonly key: string } }
  | { readonly id: "panel/playSet"; readonly data: { readonly playing: boolean } }
  | { readonly id: "panel/speedSet"; readonly data: { readonly ms: number } }
  | { readonly id: "panel/dispatchTextSet"; readonly data: { readonly text: string } }
  | { readonly id: "panel/errorSet"; readonly data: { readonly error: string | null } }
  | { readonly id: "panel/logWidthSet"; readonly data: { readonly width: number | null } };

const toggle = <T>(xs: readonly T[], x: T): T[] =>
  xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];

export const reducePanel = (s: PanelState, a: PanelAction): PanelState | undefined => {
  switch (a.id) {
    case "panel/openSet":
      // Out of sight, playback stops.
      return s.open === a.data.open
        ? undefined
        : { ...s, open: a.data.open, playing: a.data.open && s.playing };
    case "panel/selected": {
      const reveal = !a.data.fromLog;
      return s.selected === a.data.seq && s.reveal === reveal
        ? undefined
        : { ...s, selected: a.data.seq, reveal };
    }
    case "panel/filterSet":
      return { ...s, filter: a.data.text };
    case "panel/labelToggled":
      return { ...s, hidden: toggle(s.hidden, a.data.label) };
    case "panel/tabSet":
      return { ...s, tab: a.data.tab, toggled: [] };
    case "panel/nodeToggled":
      return { ...s, toggled: toggle(s.toggled, a.data.key) };
    case "panel/playSet":
      // Playing follows the cursor, so drop any pinned selection.
      return s.playing === a.data.playing
        ? undefined
        : a.data.playing
          ? { ...s, playing: true, selected: null, reveal: true }
          : { ...s, playing: false };
    case "panel/speedSet":
      return { ...s, speed: Math.max(50, a.data.ms) };
    case "panel/dispatchTextSet":
      return { ...s, dispatchText: a.data.text };
    case "panel/errorSet":
      return { ...s, error: a.data.error };
    case "panel/logWidthSet":
      return s.logWidth === a.data.width ? undefined : { ...s, logWidth: a.data.width };
  }
};

/**
 * The panel store's process: while playing, step the debugger forward every
 * `speed` ms until it catches up. `takeLatest` cancels a run when playback is
 * toggled again.
 */
export const makePanelProcess = <S, A extends Action>(
  devtools: StoreHandle<DevtoolsState<S, A>, DevtoolsAction<S, A>>,
): Process<PanelState, PanelAction> =>
  takeLatest<PanelState, PanelAction, "panel/playSet", never>(["panel/playSet"], (action, ctx) =>
    Effect.gen(function* () {
      if (!action.data.playing) return;
      let starting = true;
      while (true) {
        const next = playbackTick(devtools.getState(), starting);
        starting = false;
        if (next === "stop") {
          yield* ctx.put({ id: "panel/playSet", data: { playing: false } });
          return;
        }
        devtools.put(next);
        const { speed } = yield* ctx.select();
        yield* Effect.sleep(speed);
      }
    }),
  );
