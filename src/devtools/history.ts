/**
 * Debugger history — the pure model behind katha's debugger.
 *
 * The debugger is itself a katha store: this module is its state, its actions
 * and its reducer. Everything here is pure; `instrument.ts` wires it to the
 * store under debug.
 *
 * The model is Redux DevTools' "lifted state": a base state, a list of steps
 * recorded after it, and the state each step produced. Time travel moves a
 * cursor; importing a session re-folds the user's (pure) reducer over it.
 *
 * @module
 */

import { Cause } from "effect";
import type { Reducer } from "../reducer.ts";
import type { HandlerEvent, HandlerKind, HandlerOutcome } from "../trace.ts";
import type { Action } from "../types.ts";
import { makeViewState, reduceView, type ViewAction, type ViewState } from "./view.ts";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** Where a recorded action was put from. */
export type Source = "handle" | "process";

/** An action the store reduced. */
export interface ActionStep<A extends Action> {
  readonly kind: "action";
  /** Stable id, unique within a session; survives trimming. */
  readonly seq: number;
  /** Epoch ms when it was reduced. */
  readonly at: number;
  readonly action: A;
  readonly source: Source;
  /** `seq` of the action whose handler put this one, when known. */
  readonly cause?: number;
}

/**
 * A state set wholesale rather than reduced — the actions reduced while
 * recording was paused, collapsed into one, or a store's `restore` applied
 * to an imported or committed state.
 */
export interface SetStep<S> {
  readonly kind: "set";
  readonly seq: number;
  readonly at: number;
  readonly state: S;
  readonly label: string;
  /** How many actions it stands for (paused recording). */
  readonly count: number;
}

export type Step<S, A extends Action> = ActionStep<A> | SetStep<S>;

/** Where a handler run is: running, how it ended, or never run at all. */
export type HandlerStatus = "running" | HandlerOutcome | "dropped";

/** One handler a combinator (or katha/query) forked — or a trigger it dropped. */
export interface HandlerRun {
  readonly id: number;
  readonly kind: HandlerKind;
  /** The action that triggered it. */
  readonly trigger: Action;
  /** What the run is for, when the kind and trigger don't say (`query:key`). */
  readonly label?: string;
  /** `seq` of the trigger's step, once recorded. */
  readonly triggerSeq?: number;
  readonly status: HandlerStatus;
  /** Epoch ms. */
  readonly startedAt: number;
  readonly endedAt?: number;
  /** Why a `failed` run failed, as raised. Render it with {@linkcode runError}. */
  readonly cause?: Cause.Cause<unknown>;
}

export interface DebuggerState<S, A extends Action> {
  /** State before the first step. */
  readonly base: S;
  readonly steps: readonly Step<S, A>[];
  /** `states[i]` is the state after `steps[i]`. */
  readonly states: readonly S[];
  /** Seq of the step being viewed; `null` follows the latest (live). */
  readonly cursor: number | null;
  readonly recording: boolean;
  readonly nextSeq: number;
  /** Oldest steps beyond this are folded into `base`. */
  readonly maxAge: number;
  /**
   * Handler runs by id — the live process monitor. Keeps at most `maxAge`,
   * dropping the oldest finished first. Not part of a session.
   */
  readonly handlers: Readonly<Record<number, HandlerRun>>;
  /**
   * Playback: stepping the cursor forward on its own, every `speed` ms, until
   * it reaches live. Moving the cursor any other way stops it. Not part of a
   * session.
   */
  readonly playing: boolean;
  /** Ms between playback steps. */
  readonly speed: number;
  /** What the Debugger tab shows of all this. Not part of a session. */
  readonly view: ViewState;
}

/** Fastest playback step, in ms. */
export const MIN_SPEED = 50;

export const makeDebuggerState = <S, A extends Action>(
  base: S,
  maxAge = 500,
): DebuggerState<S, A> => ({
  base,
  steps: [],
  states: [],
  cursor: null,
  recording: true,
  nextSeq: 1,
  maxAge,
  handlers: {},
  playing: false,
  speed: 400,
  view: makeViewState(),
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** A portable session: enough to rebuild history with the reducer. */
export interface Session<S, A extends Action> {
  readonly version: 1;
  readonly base: S;
  readonly steps: readonly Step<S, A>[];
}

export type DebuggerAction<S, A extends Action> =
  | {
      readonly id: "debugger/recorded";
      readonly data: {
        readonly action: A;
        /** The state the store's reduction produced. */
        readonly state: S;
        readonly at: number;
        readonly source: Source;
        /** The action whose handler put this one. */
        readonly trigger?: Action;
        /**
         * The store held this action rather than reduce it (it was put while
         * the store showed a past state), so `state` is not its result.
         */
        readonly held?: boolean;
      };
    }
  | { readonly id: "debugger/jumped"; readonly data: { readonly seq: number } }
  | { readonly id: "debugger/stepped"; readonly data: { readonly by: number } }
  | { readonly id: "debugger/live" }
  | { readonly id: "debugger/committed" }
  | { readonly id: "debugger/reverted" }
  | { readonly id: "debugger/recordingSet"; readonly data: { readonly recording: boolean } }
  | { readonly id: "debugger/imported"; readonly data: Session<S, A> }
  /** Start playback; from live it begins at the first step. */
  | { readonly id: "debugger/playStarted" }
  /** One step forward by playback itself, which (unlike `stepped`) keeps playing. */
  | { readonly id: "debugger/playStepped" }
  | { readonly id: "debugger/playStopped" }
  | { readonly id: "debugger/speedSet"; readonly data: { readonly ms: number } }
  /** Put `action` into the app's store: the dispatch box. Unchecked JSON, so any action. */
  | { readonly id: "debugger/dispatched"; readonly data: { readonly action: Action } }
  | {
      readonly id: "debugger/handler";
      readonly data: { readonly event: HandlerEvent; readonly at: number };
    }
  | ViewAction;

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export const indexOfSeq = <S, A extends Action>(h: DebuggerState<S, A>, seq: number): number =>
  h.steps.findIndex((s) => s.seq === seq);

/** State after the step at `index`; `-1` is the base. */
export const stateAtIndex = <S, A extends Action>(h: DebuggerState<S, A>, index: number): S =>
  index < 0 ? h.base : h.states[index];

/** The latest state — what the store holds while live. */
export const liveState = <S, A extends Action>(h: DebuggerState<S, A>): S =>
  stateAtIndex(h, h.states.length - 1);

/** Index of the step being viewed: the cursor's, or the last while live. */
export const viewedIndex = <S, A extends Action>(h: DebuggerState<S, A>): number =>
  h.cursor === null ? h.steps.length - 1 : indexOfSeq(h, h.cursor);

/** The state the store should hold: the cursor's while travelling, else live. */
export const visibleState = <S, A extends Action>(h: DebuggerState<S, A>): S =>
  stateAtIndex(h, viewedIndex(h));

export const isTravelling = <S, A extends Action>(h: DebuggerState<S, A>): boolean =>
  h.cursor !== null;

/** The steps a given step caused, transitively — the saga chain it set off. */
export const effectsOf = <S, A extends Action>(h: DebuggerState<S, A>, seq: number): number[] => {
  const out: number[] = [];
  const frontier = [seq];
  while (frontier.length > 0) {
    const parent = frontier.shift();
    for (const s of h.steps) {
      if (s.kind === "action" && s.cause === parent) {
        out.push(s.seq);
        frontier.push(s.seq);
      }
    }
  }
  return out;
};

/** Handler runs, oldest first. */
/** Why a run failed, rendered as text (message and stack), or `undefined` if it didn't. */
export const runError = (run: HandlerRun): string | undefined =>
  run.cause === undefined ? undefined : Cause.pretty(run.cause);

export const handlerRuns = <S, A extends Action>(h: DebuggerState<S, A>): HandlerRun[] =>
  Object.values(h.handlers).sort((a, b) => a.id - b.id);

/** Handler runs the step `seq` triggered, oldest first. */
export const handlersOf = <S, A extends Action>(
  h: DebuggerState<S, A>,
  seq: number,
): HandlerRun[] => handlerRuns(h).filter((r) => r.triggerSeq === seq);

export const toSession = <S, A extends Action>(h: DebuggerState<S, A>): Session<S, A> => ({
  version: 1,
  base: h.base,
  steps: h.steps,
});

// ---------------------------------------------------------------------------
// Folding
// ---------------------------------------------------------------------------

const applyStep = <S, A extends Action>(reduce: Reducer<S, A>, state: S, step: Step<S, A>): S =>
  step.kind === "set" ? step.state : (reduce(state, step.action) ?? state);

/** The state after each of `steps`, folding the user's reducer from `base`. */
const foldStates = <S, A extends Action>(
  reduce: Reducer<S, A>,
  base: S,
  steps: readonly Step<S, A>[],
): S[] => {
  const states: S[] = [];
  let prev = base;
  for (const step of steps) {
    prev = applyStep(reduce, prev, step);
    states.push(prev);
  }
  return states;
};

/** Fold the oldest steps beyond `maxAge` into the base. */
const trim = <S, A extends Action>(h: DebuggerState<S, A>): DebuggerState<S, A> => {
  const excess = h.steps.length - h.maxAge;
  if (excess <= 0) return h;
  const dropped = new Set(h.steps.slice(0, excess).map((s) => s.seq));
  const steps = h.steps.slice(excess);
  return {
    ...h,
    base: h.states[excess - 1],
    steps,
    states: h.states.slice(excess),
    cursor: h.cursor !== null && dropped.has(h.cursor) ? (steps[0]?.seq ?? null) : h.cursor,
  };
};

const append = <S, A extends Action>(
  h: DebuggerState<S, A>,
  step: Step<S, A>,
  state: S,
): DebuggerState<S, A> =>
  trim({
    ...h,
    steps: [...h.steps, step],
    states: [...h.states, state],
    nextSeq: Math.max(h.nextSeq, step.seq + 1),
  });

/** Seq of the latest recorded step whose action is `action` (by reference). */
const seqOfAction = <S, A extends Action>(
  h: DebuggerState<S, A>,
  action: Action,
): number | undefined => {
  for (let i = h.steps.length - 1; i >= 0; i--) {
    const s = h.steps[i];
    if (s.kind === "action" && s.action === action) return s.seq;
  }
  return undefined;
};

/** State after the latest recorded step whose action is `action`, if kept. */
export const stateOfAction = <S, A extends Action>(
  h: DebuggerState<S, A>,
  action: Action,
): S | undefined => {
  const seq = seqOfAction(h, action);
  return seq === undefined ? undefined : h.states[indexOfSeq(h, seq)];
};

/** Link runs whose trigger was not yet recorded to the step just made. */
const linkHandlers = <S, A extends Action>(
  h: DebuggerState<S, A>,
  step: ActionStep<A>,
): DebuggerState<S, A> => {
  const unlinked = Object.values(h.handlers).filter(
    (r) => r.triggerSeq === undefined && r.trigger === step.action,
  );
  if (unlinked.length === 0) return h;
  const handlers = { ...h.handlers };
  for (const r of unlinked) handlers[r.id] = { ...r, triggerSeq: step.seq };
  return { ...h, handlers };
};

/** Keep at most `maxAge` runs, dropping the oldest finished ones first. */
const trimHandlers = (
  handlers: Record<number, HandlerRun>,
  maxAge: number,
): Record<number, HandlerRun> => {
  const runs = Object.values(handlers).sort((a, b) => a.id - b.id);
  let excess = runs.length - maxAge;
  if (excess <= 0) return handlers;
  const out = { ...handlers };
  for (const r of runs) {
    if (excess <= 0) break;
    if (r.status === "running") continue;
    delete out[r.id];
    excess--;
  }
  return out;
};

/** Apply a handler lifecycle event. */
const reduceHandler = <S, A extends Action>(
  h: DebuggerState<S, A>,
  event: HandlerEvent,
  at: number,
): DebuggerState<S, A> | undefined => {
  if (event.type === "ended") {
    const run = h.handlers[event.id];
    if (!run) return undefined;
    return {
      ...h,
      handlers: {
        ...h.handlers,
        [run.id]: {
          ...run,
          status: event.outcome,
          endedAt: at,
          ...(event.cause !== undefined && { cause: event.cause }),
        },
      },
    };
  }
  const triggerSeq = seqOfAction(h, event.trigger);
  const run: HandlerRun = {
    id: event.id,
    kind: event.kind,
    trigger: event.trigger,
    ...(event.label !== undefined && { label: event.label }),
    ...(triggerSeq !== undefined && { triggerSeq }),
    status: event.type === "started" ? "running" : "dropped",
    startedAt: at,
    ...(event.type === "dropped" && { endedAt: at }),
  };
  return { ...h, handlers: trimHandlers({ ...h.handlers, [run.id]: run }, h.maxAge) };
};

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

/**
 * After an import or a commit, append a `"restored"` step when the store's
 * `restore` changes the state the store goes live on. Recorded as a step, not
 * folded in silently, so the debugger shows what was reset and why — and
 * stepping back one shows the state as it was.
 */
const withRestored = <S, A extends Action>(
  restore: ((state: S) => S) | undefined,
  h: DebuggerState<S, A>,
  at: number,
): DebuggerState<S, A> => {
  if (restore === undefined) return h;
  const live = liveState(h);
  const restored = restore(live);
  if (restored === live) return h;
  return append(
    h,
    { kind: "set", seq: h.nextSeq, at, state: restored, label: "restored", count: 0 },
    restored,
  );
};

/** Moving the cursor by hand ends playback. */
const stopped = <S, A extends Action>(h: DebuggerState<S, A>): DebuggerState<S, A> =>
  h.playing ? { ...h, playing: false } : h;

/** Drop a pinned selection: the inspector follows the cursor, and the log reveals it. */
const following = <S, A extends Action>(h: DebuggerState<S, A>): DebuggerState<S, A> =>
  h.view.selected === null && h.view.reveal
    ? h
    : { ...h, view: { ...h.view, selected: null, reveal: true } };

/** The cursor at `index`: `null` (live) at the last step. */
const cursorAt = <S, A extends Action>(h: DebuggerState<S, A>, index: number): number | null =>
  index === h.steps.length - 1 ? null : h.steps[index].seq;

/**
 * The debugger store's reducer, closed over the reducer of the store under
 * debug — which must be pure, since importing replays it — and
 * the store's `restore`, if its config has one (`StoreConfig.restore`),
 * applied to states imported or committed.
 */
export const makeDebuggerReducer =
  <S, A extends Action>(reduce: Reducer<S, A>, restore?: (state: S) => S) =>
  (h: DebuggerState<S, A>, action: DebuggerAction<S, A>): DebuggerState<S, A> | undefined => {
    switch (action.id) {
      case "debugger/recorded": {
        const { action: recorded, at, source, trigger, held } = action.data;
        // While live the store's own reduction is exact. While travelling the
        // store is frozen at the cursor, so fold the action onto live history.
        const state =
          isTravelling(h) || held
            ? (reduce(liveState(h), recorded) ?? liveState(h))
            : action.data.state;
        if (!h.recording) {
          // Collapse into one trailing "paused" step, so the fold stays exact
          // without keeping each action.
          const last = h.steps.at(-1);
          const tail = last?.kind === "set" && last.label === "paused" ? last : undefined;
          const step: SetStep<S> = {
            kind: "set",
            seq: tail?.seq ?? h.nextSeq,
            at,
            state,
            label: "paused",
            count: (tail?.count ?? 0) + 1,
          };
          if (!tail) return append(h, step, state);
          return {
            ...h,
            steps: [...h.steps.slice(0, -1), step],
            states: [...h.states.slice(0, -1), state],
          };
        }
        const cause = trigger ? seqOfAction(h, trigger) : undefined;
        const step: ActionStep<A> = {
          kind: "action",
          seq: h.nextSeq,
          at,
          action: recorded,
          source,
          ...(cause !== undefined && { cause }),
        };
        return append(linkHandlers(h, step), step, state);
      }
      case "debugger/jumped": {
        const index = indexOfSeq(h, action.data.seq);
        if (index < 0) return undefined;
        return { ...following(stopped(h)), cursor: cursorAt(h, index) };
      }
      case "debugger/stepped": {
        if (h.steps.length === 0) return undefined;
        const index = Math.min(h.steps.length - 1, Math.max(0, viewedIndex(h) + action.data.by));
        return { ...following(stopped(h)), cursor: cursorAt(h, index) };
      }
      case "debugger/live": {
        const next = following(stopped(h));
        return next === h && h.cursor === null ? undefined : { ...next, cursor: null };
      }
      case "debugger/playStarted":
        // Nothing to play back with fewer than two steps.
        if (h.playing || h.steps.length < 2) return undefined;
        return { ...following(h), playing: true, cursor: h.cursor ?? h.steps[0].seq };
      case "debugger/playStepped":
        if (!h.playing || h.cursor === null) return undefined;
        return { ...following(h), cursor: cursorAt(h, viewedIndex(h) + 1) };
      case "debugger/playStopped":
        return h.playing ? stopped(h) : undefined;
      case "debugger/speedSet": {
        const speed = Math.max(MIN_SPEED, action.data.ms);
        return h.speed === speed ? undefined : { ...h, speed };
      }
      case "debugger/committed":
        return withRestored(
          restore,
          { ...following(stopped(h)), base: visibleState(h), steps: [], states: [], cursor: null },
          h.steps[viewedIndex(h)]?.at ?? 0,
        );
      case "debugger/reverted":
        return { ...following(stopped(h)), steps: [], states: [], cursor: null };
      case "debugger/recordingSet":
        return h.recording === action.data.recording
          ? undefined
          : { ...h, recording: action.data.recording };
      case "debugger/imported": {
        const { base, steps } = action.data;
        const nextSeq = steps.reduce((n, s) => Math.max(n, s.seq + 1), 1);
        const states = foldStates(reduce, base, steps);
        return withRestored(
          restore,
          { ...following(stopped(h)), base, steps, states, cursor: null, nextSeq },
          steps.at(-1)?.at ?? 0,
        );
      }
      case "debugger/handler":
        return reduceHandler(h, action.data.event, action.data.at);
      case "debugger/dispatched":
        return undefined;
      default: {
        const view = reduceView(h.view, action);
        return view && { ...h, view };
      }
    }
  };

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

export type Path = readonly (string | number)[];

export type Change =
  | { readonly kind: "added"; readonly path: Path; readonly after: unknown }
  | { readonly kind: "removed"; readonly path: Path; readonly before: unknown }
  | {
      readonly kind: "changed";
      readonly path: Path;
      readonly before: unknown;
      readonly after: unknown;
    };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Structural diff of two plain values. Reference-equal subtrees are skipped
 * without descent, so diffing two states that share structure — the norm for
 * reducer output — costs only the changed path.
 */
export const diff = (before: unknown, after: unknown, path: Path = []): Change[] => {
  if (Object.is(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    const out: Change[] = [];
    const n = Math.max(before.length, after.length);
    for (let i = 0; i < n; i++) {
      if (i >= after.length) out.push({ kind: "removed", path: [...path, i], before: before[i] });
      else if (i >= before.length) out.push({ kind: "added", path: [...path, i], after: after[i] });
      else out.push(...diff(before[i], after[i], [...path, i]));
    }
    return out;
  }
  if (isRecord(before) && isRecord(after)) {
    const out: Change[] = [];
    for (const key of Object.keys(before)) {
      if (!Object.hasOwn(after, key))
        out.push({ kind: "removed", path: [...path, key], before: before[key] });
      else out.push(...diff(before[key], after[key], [...path, key]));
    }
    for (const key of Object.keys(after)) {
      if (!Object.hasOwn(before, key))
        out.push({ kind: "added", path: [...path, key], after: after[key] });
    }
    return out;
  }
  return [{ kind: "changed", path, before, after }];
};

/** Changes the step at `index` made — against the state before it. */
export const diffAt = <S, A extends Action>(h: DebuggerState<S, A>, index: number): Change[] =>
  index < 0 || index >= h.states.length
    ? []
    : diff(stateAtIndex(h, index - 1), stateAtIndex(h, index));

/** Render a path the way you'd write it in code: `todos[2].done`. */
export const formatPath = (path: Path): string =>
  path.reduce<string>(
    (acc, p) => (typeof p === "number" ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p),
    "",
  ) || "(root)";
