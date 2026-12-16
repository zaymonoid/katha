/**
 * Redux DevTools browser-extension bridge.
 *
 * Mirrors a katha debugger (`makeDevtools().handle`) into the Redux DevTools
 * extension through its `connect()` API, and maps what the extension asks for
 * — jump, skip, commit, import, pause, dispatch — back onto debugger actions.
 *
 * The debugger store stays the single source of truth. The bridge never keeps
 * history of its own: it watches the debugger's state and tells the extension
 * what changed, and turns extension messages into debugger actions.
 *
 * ## Ids
 *
 * The extension's action ids are our step seqs. Every lifted state we send
 * keys `actionsById` by seq (id 0 is `@@INIT`, the base) and sets
 * `nextActionId` to the debugger's `nextSeq`. A plain `send(action, state)`
 * makes the extension take id `nextActionId++`, and recording a step takes
 * seq `nextSeq++`, so the two counters advance together. That keeps
 * {@linkcode seqOfActionId} a lookup rather than a table to maintain.
 *
 * ## What is resent
 *
 * The extension keeps its own lifted state and replays edits on it with its
 * own reducer — which is not ours, can't run ours, and doesn't know about
 * katha's paused-step collapsing or our `maxAge`. So we never trust its copy
 * after an edit. {@linkcode planSync} compares two debugger states:
 *
 * - a pure append (new steps at the end, maybe the oldest trimmed into the
 *   base, nothing else touched) goes out as cheap `send(action, state)`s;
 * - while recording is paused and nothing but the collapsed tail changed,
 *   nothing is sent (the extension drops sends while paused anyway);
 * - anything else — toggle, commit, revert, sweep, import, a jump, pausing —
 *   resends the whole lifted state with `send(null, liftedState)`, built from
 *   the debugger state by {@linkcode toLiftedState}. Not `init`: `init` resets
 *   the extension's instance and loses the monitor's selection.
 *
 * A jump resends too, so a jump made from another panel shows in the
 * extension. That serializes the whole history per jump (up to `maxAge`
 * steps); cheap enough for a dev tool, and the first thing to optimise.
 *
 * Extension requests we can't honour (jump to `@@INIT`, reorder, lock) also
 * resend, which snaps the extension back to what the debugger really shows.
 *
 * @module
 */

import type { Action, StoreHandle } from "../types.ts";
import {
  type DevtoolsAction,
  type DevtoolsState,
  indexOfSeq,
  type Session,
  type Step,
  viewedIndex,
} from "./history.ts";

// ---------------------------------------------------------------------------
// The extension's protocol (the part we use)
// ---------------------------------------------------------------------------

/** A Redux action as the extension displays it. */
export interface ReduxAction {
  readonly type: string;
  readonly [key: string]: unknown;
}

/** One entry of the extension's `actionsById`. */
export interface PerformAction {
  readonly type: "PERFORM_ACTION";
  readonly action: ReduxAction;
  readonly timestamp: number;
}

/** The extension's history model — `redux-devtools-instrument`'s lifted state. */
export interface LiftedState<S> {
  readonly monitorState: unknown;
  readonly nextActionId: number;
  readonly actionsById: Readonly<Record<number, PerformAction>>;
  readonly stagedActionIds: readonly number[];
  readonly skippedActionIds: readonly number[];
  readonly committedState: S;
  readonly currentStateIndex: number;
  readonly computedStates: readonly { readonly state: S; readonly error?: string }[];
  readonly isLocked: boolean;
  readonly isPaused: boolean;
}

/** A message the extension delivers to `subscribe` listeners. */
export interface ExtensionMessage {
  readonly type: string;
  readonly payload?: unknown;
  readonly state?: unknown;
}

/** What `__REDUX_DEVTOOLS_EXTENSION__.connect()` returns. */
export interface ReduxDevtoolsConnection {
  init(state: unknown): void;
  send(action: ReduxAction | null, state: unknown): void;
  subscribe(listener: (message: ExtensionMessage) => void): (() => void) | undefined;
  unsubscribe(): void;
  error?(message: string): void;
}

/** `window.__REDUX_DEVTOOLS_EXTENSION__`, as far as we need it. */
export interface ReduxDevtoolsExtension {
  connect(options?: Record<string, unknown>): ReduxDevtoolsConnection;
}

// ---------------------------------------------------------------------------
// katha → extension
// ---------------------------------------------------------------------------

/** `type` the extension shows for a set step (hand edit, paused span). */
export const SET_TYPE = "@@katha/set";
/** `type` of the extension's id-0 entry, the base. */
export const INIT_TYPE = "@@INIT";

/** Debugger metadata attached to every action shown in the extension. */
export interface KathaMeta {
  readonly seq: number;
  readonly source?: "handle" | "process";
  /** Seq — and so extension action id — of the action that caused this one. */
  readonly cause?: number;
}

/**
 * A step as the extension shows it: katha's `{id, ...}` becomes
 * `{type: id, ...}`, with seq, source and cause under `katha`.
 */
export const toReduxAction = <S, A extends Action>(step: Step<S, A>): ReduxAction => {
  if (step.kind === "set") {
    return { type: SET_TYPE, label: step.label, count: step.count, katha: { seq: step.seq } };
  }
  const { id, ...rest } = step.action;
  const katha: KathaMeta = {
    seq: step.seq,
    source: step.source,
    ...(step.cause !== undefined && { cause: step.cause }),
  };
  return { type: id, ...rest, katha };
};

/** Back from the extension's form: `{type, ...}` → `{id: type, ...}`. */
export const fromReduxAction = (action: ReduxAction): Action => {
  const { type, katha: _meta, ...rest } = action;
  return { ...rest, id: type };
};

/** The debugger state as the extension's lifted state. Ids are seqs. */
export const toLiftedState = <S, A extends Action>(h: DevtoolsState<S, A>): LiftedState<S> => {
  const actionsById: Record<number, PerformAction> = {
    0: {
      type: "PERFORM_ACTION",
      action: { type: INIT_TYPE },
      timestamp: h.steps[0]?.at ?? 0,
    },
  };
  for (const step of h.steps) {
    actionsById[step.seq] = {
      type: "PERFORM_ACTION",
      action: toReduxAction(step),
      timestamp: step.at,
    };
  }
  return {
    monitorState: {},
    nextActionId: h.nextSeq,
    actionsById,
    stagedActionIds: [0, ...h.steps.map((s) => s.seq)],
    skippedActionIds: h.skipped,
    committedState: h.base,
    currentStateIndex: viewedIndex(h) + 1,
    computedStates: [{ state: h.base }, ...h.states.map((state) => ({ state }))],
    isLocked: false,
    isPaused: !h.recording,
  };
};

/** One call to make on the extension connection. */
export type Outbound<S> =
  | { readonly kind: "action"; readonly action: ReduxAction; readonly state: S }
  | { readonly kind: "lifted"; readonly lifted: LiftedState<S> };

const sameArray = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The steps `next` added on top of `prev`, if that is all that changed —
 * allowing for the oldest steps having been trimmed into the base.
 */
const appended = <S, A extends Action>(
  prev: DevtoolsState<S, A>,
  next: DevtoolsState<S, A>,
): readonly number[] | undefined => {
  if (!prev.recording || !next.recording || prev.cursor !== next.cursor) return undefined;
  const firstNew = next.steps.findIndex((s) => s.seq >= prev.nextSeq);
  // Nothing new means something else changed — a commit looks like a trim of
  // every step, but the extension must hear about it.
  if (firstNew < 0) return undefined;
  const kept = firstNew;
  if (next.steps.slice(kept).some((s) => s.seq < prev.nextSeq)) return undefined;
  const offset = prev.steps.length - kept;
  if (offset < 0) return undefined;
  for (let i = 0; i < kept; i++) {
    if (next.steps[i] !== prev.steps[offset + i]) return undefined;
    if (next.states[i] !== prev.states[offset + i]) return undefined;
  }
  const base = offset === 0 ? prev.base : prev.states[offset - 1];
  if (next.base !== base) return undefined;
  const keptSeqs = new Set(next.steps.slice(0, kept).map((s) => s.seq));
  const skipped = prev.skipped.filter((seq) => keptSeqs.has(seq));
  if (!sameArray(skipped, next.skipped)) return undefined;
  return next.steps.slice(kept).map((_, i) => kept + i);
};

/** Only the collapsed "paused" tail moved, while not recording. */
const pausedTail = <S, A extends Action>(
  prev: DevtoolsState<S, A>,
  next: DevtoolsState<S, A>,
): boolean =>
  !prev.recording &&
  !next.recording &&
  prev.base === next.base &&
  prev.cursor === next.cursor &&
  sameArray(prev.skipped, next.skipped) &&
  next.steps.length >= prev.steps.length &&
  next.steps.length - prev.steps.length <= 1 &&
  prev.steps.slice(0, -1).every((s, i) => s === next.steps[i]);

/** What to tell the extension when the debugger goes from `prev` to `next`. */
export const planSync = <S, A extends Action>(
  prev: DevtoolsState<S, A>,
  next: DevtoolsState<S, A>,
): readonly Outbound<S>[] => {
  if (prev === next) return [];
  const added = appended(prev, next);
  if (added) {
    return added.map((i) => ({
      kind: "action",
      action: toReduxAction(next.steps[i]),
      state: next.states[i],
    }));
  }
  if (pausedTail(prev, next)) return [];
  return [{ kind: "lifted", lifted: toLiftedState(next) }];
};

// ---------------------------------------------------------------------------
// extension → katha
// ---------------------------------------------------------------------------

/**
 * The step seq an extension action id names: ids are seqs (see the module
 * docs), so this checks the step still exists. Id 0 is the base, which the
 * debugger can't put its cursor on.
 */
export const seqOfActionId = <S, A extends Action>(
  h: DevtoolsState<S, A>,
  actionId: number,
): number | undefined => (indexOfSeq(h, actionId) >= 0 ? actionId : undefined);

/** Seq at a `computedStates` index: 0 is the base, `i` is `steps[i - 1]`. */
const seqAtIndex = <S, A extends Action>(
  h: DevtoolsState<S, A>,
  index: number,
): number | undefined => h.steps[index - 1]?.seq;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isReduxAction = (v: unknown): v is ReduxAction => isRecord(v) && typeof v.type === "string";

/**
 * Rebuild a session from a lifted state the extension imported (or the
 * array-of-actions form). Seqs are the extension's ids; set steps take their
 * state from `computedStates`, since we don't send it with the action.
 */
export const fromLiftedState = <S, A extends Action>(
  lifted: unknown,
  fallbackBase: S,
): Session<S, A> | undefined => {
  if (Array.isArray(lifted)) {
    const steps: Step<S, A>[] = lifted.filter(isReduxAction).map((action, i) => ({
      kind: "action",
      seq: i + 1,
      at: 0,
      action: fromReduxAction(action) as A,
      source: "handle",
    }));
    return { version: 1, base: fallbackBase, steps, skipped: [] };
  }
  if (!isRecord(lifted) || !Array.isArray(lifted.stagedActionIds)) return undefined;
  if (!isRecord(lifted.actionsById)) return undefined;
  const actionsById = lifted.actionsById;
  const staged = lifted.stagedActionIds as unknown[];
  const computed = Array.isArray(lifted.computedStates) ? lifted.computedStates : [];
  const stateAt = (i: number): S | undefined => {
    const entry = computed[i];
    return isRecord(entry) && "state" in entry ? (entry.state as S) : undefined;
  };
  const base = "committedState" in lifted ? (lifted.committedState as S) : stateAt(0);
  if (base === undefined) return undefined;

  const steps: Step<S, A>[] = [];
  staged.forEach((id, i) => {
    if (typeof id !== "number" || id === 0) return;
    const entry = actionsById[id];
    if (!isRecord(entry) || !isReduxAction(entry.action)) return;
    const action = entry.action;
    const at = typeof entry.timestamp === "number" ? entry.timestamp : 0;
    const meta = isRecord(action.katha) ? action.katha : {};
    if (action.type === SET_TYPE) {
      const state = stateAt(i);
      if (state === undefined) return;
      steps.push({
        kind: "set",
        seq: id,
        at,
        state,
        label: typeof action.label === "string" ? action.label : "set",
        count: typeof action.count === "number" ? action.count : 0,
      });
      return;
    }
    steps.push({
      kind: "action",
      seq: id,
      at,
      action: fromReduxAction(action) as A,
      source: meta.source === "process" ? "process" : "handle",
      ...(typeof meta.cause === "number" && { cause: meta.cause }),
    });
  });
  const seqs = new Set(steps.map((s) => s.seq));
  const skipped = Array.isArray(lifted.skippedActionIds)
    ? lifted.skippedActionIds.filter((id): id is number => typeof id === "number" && seqs.has(id))
    : [];
  return { version: 1, base, steps, skipped };
};

/**
 * Parse what a user typed into the extension's dispatcher. JSON objects with
 * `type` (or `id`) become katha actions; a bare word is an action id. The
 * extension evaluates JS here for Redux; we don't eval.
 */
export const parseActionString = (input: string): Action | undefined => {
  const text = input.trim();
  if (text === "") return undefined;
  if (text.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (isReduxAction(parsed)) return fromReduxAction(parsed);
      if (isRecord(parsed) && typeof parsed.id === "string") return parsed as Action;
    } catch {
      return undefined;
    }
    return undefined;
  }
  const word = text.replace(/^(['"`])(.*)\1$/, "$2");
  return /^[^\s{}[\]]+$/.test(word) ? { id: word } : undefined;
};

/** What an extension message asks of the debugger and the app store. */
export interface Inbound<S, A extends Action> {
  readonly devtools: readonly DevtoolsAction<S, A>[];
  /** An action to put on the app store (`ACTION` messages). */
  readonly app?: Action;
  /**
   * Resend the lifted state now: the request changes nothing on our side, so
   * planSync won't, but the extension already applied it to its own copy.
   */
  readonly resync: boolean;
}

const none: Inbound<never, never> = { devtools: [], resync: false };
const resync: Inbound<never, never> = { devtools: [], resync: true };

const jumpTo = <S, A extends Action>(seq: number | undefined): Inbound<S, A> =>
  seq === undefined
    ? resync
    : { devtools: [{ id: "devtools/jumped", data: { seq } }], resync: false };

/** Translate one extension message, against the debugger state it acts on. */
export const fromExtensionMessage = <S, A extends Action>(
  h: DevtoolsState<S, A>,
  message: ExtensionMessage,
): Inbound<S, A> => {
  switch (message.type) {
    case "START":
    case "UPDATE":
      return resync;
    case "ACTION": {
      const app =
        typeof message.payload === "string" ? parseActionString(message.payload) : undefined;
      return app ? { devtools: [], app, resync: false } : none;
    }
    case "DISPATCH":
      break;
    default:
      return none;
  }
  const p = isRecord(message.payload) ? message.payload : {};
  switch (p.type) {
    case "JUMP_TO_STATE":
      return jumpTo(
        typeof p.actionId === "number"
          ? seqOfActionId(h, p.actionId)
          : typeof p.index === "number"
            ? seqAtIndex(h, p.index)
            : undefined,
      );
    case "JUMP_TO_ACTION":
      return jumpTo(typeof p.actionId === "number" ? seqOfActionId(h, p.actionId) : undefined);
    case "TOGGLE_ACTION": {
      const seq = typeof p.id === "number" ? seqOfActionId(h, p.id) : undefined;
      return seq === undefined
        ? resync
        : { devtools: [{ id: "devtools/skipToggled", data: { seq } }], resync: false };
    }
    case "COMMIT":
      return { devtools: [{ id: "devtools/committed" }], resync: false };
    // RESET means "back to the initial state" in Redux; the debugger only
    // remembers the last commit, so both drop the staged steps.
    case "ROLLBACK":
    case "RESET":
      return { devtools: [{ id: "devtools/reverted" }], resync: false };
    case "SWEEP":
      return { devtools: [{ id: "devtools/swept" }], resync: false };
    case "PAUSE_RECORDING":
      return {
        devtools: [{ id: "devtools/recordingSet", data: { recording: !p.status } }],
        resync: false,
      };
    case "IMPORT_STATE": {
      const session = fromLiftedState<S, A>(p.nextLiftedState, h.base);
      return session
        ? { devtools: [{ id: "devtools/imported", data: session }], resync: false }
        : resync;
    }
    // Not supported (features off): undo the extension's local change.
    case "REORDER_ACTION":
    case "LOCK_CHANGES":
      return resync;
    default:
      return none;
  }
};

// ---------------------------------------------------------------------------
// The bridge — effects at the edge
// ---------------------------------------------------------------------------

export interface ReduxDevtoolsOptions<S, A extends Action> {
  /** Instance name shown in the extension. */
  readonly name?: string;
  /** The app store's handle: enables the extension's action dispatcher. */
  readonly store?: StoreHandle<S, A>;
  /** The extension; defaults to `globalThis.__REDUX_DEVTOOLS_EXTENSION__`. */
  readonly extension?: ReduxDevtoolsExtension;
}

/**
 * Connect a katha debugger to the Redux DevTools extension. Returns a
 * function that disconnects; a no-op when the extension isn't installed.
 *
 * ```ts
 * const devtools = makeDevtools<State, Action>();
 * const store = yield* makeStore(devtools.instrument(config));
 * const disconnect = connectReduxDevtools(devtools.handle, { store: store.handle });
 * ```
 */
export function connectReduxDevtools<S, A extends Action>(
  handle: StoreHandle<DevtoolsState<S, A>, DevtoolsAction<S, A>>,
  options: ReduxDevtoolsOptions<S, A> = {},
): () => void {
  const extension =
    options.extension ??
    (globalThis as { __REDUX_DEVTOOLS_EXTENSION__?: ReduxDevtoolsExtension })
      .__REDUX_DEVTOOLS_EXTENSION__;
  if (!extension) return () => {};

  const { store } = options;
  const connection = extension.connect({
    name: options.name ?? "katha",
    features: {
      pause: true,
      lock: false,
      persist: false,
      export: true,
      import: "custom",
      jump: true,
      skip: true,
      reorder: false,
      dispatch: store !== undefined,
      test: false,
    },
  });

  const sendLifted = (h: DevtoolsState<S, A>) => connection.send(null, toLiftedState(h));

  // init resets the extension's instance (ids from 1); the lifted state then
  // brings it up to the debugger's history and seq counter.
  let prev = handle.getState();
  connection.init(prev.base);
  sendLifted(prev);

  const unwatch = handle.subscribe((next) => {
    for (const out of planSync(prev, next)) {
      if (out.kind === "action") connection.send(out.action, out.state);
      else connection.send(null, out.lifted);
    }
    prev = next;
  });

  const unlisten = connection.subscribe((message) => {
    const inbound = fromExtensionMessage(handle.getState(), message);
    for (const action of inbound.devtools) handle.put(action);
    if (inbound.app) {
      if (store) store.put(inbound.app as A);
      else connection.error?.("katha: pass `store` to connectReduxDevtools to dispatch");
    }
    // Edits that change the debugger state are resent by planSync once they
    // land; resync covers requests that change nothing on our side.
    if (inbound.resync) sendLifted(handle.getState());
  });

  return () => {
    unwatch();
    unlisten?.();
    connection.unsubscribe();
  };
}
