/**
 * Instrument a store for debugging.
 *
 * `makeDebugger()` returns a debugger whose own state lives in a katha store
 * (see `history.ts`), and `instrument(config)` to wrap the config of the store
 * under debug. The wrapped store:
 *
 * - records every transition into the debugger store, with where it was put
 *   from and which action's handler put it;
 * - honours an override action, so the debugger can set its state — the only
 *   way time travel, commit and import reach the store;
 * - reports the lifecycle of every combinator handler (started, ended,
 *   dropped) to the debugger's process monitor;
 * - while the debugger is travelling, holds its state at the cursor: new
 *   actions are recorded (and folded onto live history) but not shown.
 *
 * The debugger store's own process overrides the store's state to follow the
 * cursor, and plays history back.
 *
 * The debugger runs inside the instrumented store's root process, so it lives
 * and dies with the store's scope.
 *
 * @module
 */

import { Effect, Layer, PubSub, SubscriptionRef } from "effect";
import { takeEvery, takeLatest } from "../combinators.ts";
import { makeStore, StoreInstrument } from "../makeStore.ts";
import { createStoreRef } from "../ref.ts";
import { CurrentTrigger, type HandlerTracer, withHandlerTracer } from "../trace.ts";
import type {
  Action,
  Process,
  Store,
  StoreConfig,
  StoreContext,
  StoreHandle,
  Transition,
} from "../types.ts";
import type { Devtool } from "./devtool.ts";
import {
  type DebuggerAction,
  type DebuggerState,
  isTravelling,
  liveState,
  makeDebuggerReducer,
  makeDebuggerState,
  type Source,
  stateOfAction,
  visibleState,
} from "./history.ts";

/** Id of the action the debugger puts to set the store's state. */
export const OVERRIDE = "@@katha/debugger/override";

interface Override<S> {
  readonly id: typeof OVERRIDE;
  readonly state: S;
  /** Whether the store holds at `state` (time travel) or follows live history. */
  readonly travelling: boolean;
}

const isOverride = <S>(a: Action): a is Override<S> => a.id === OVERRIDE;

export interface DebuggerOptions {
  /** Steps kept before the oldest is folded into the base. Default 500. */
  readonly maxAge?: number;
  /** Clock for step timestamps. Default `Date.now`. */
  readonly now?: () => number;
  /**
   * Instrument for the debugger's own store: another debugger's `instrument`,
   * to debug this one ("devtoolception"). Default: none, never instrumented.
   */
  readonly instrumentSelf?: StoreInstrument;
}

/**
 * The debugger store's handle. Its consumers — the debugger, the extension
 * bridge — treat the app's states and actions as opaque data, so it is not
 * typed by the app's own.
 */
export type DebuggerHandle = StoreHandle<
  DebuggerState<unknown, Action>,
  DebuggerAction<unknown, Action>
>;

/**
 * A debugger: a devtool (mount it with `mountDevtool`) and the instrument
 * that records the store it debugs. Its view loads when its tab first opens.
 */
export interface Debugger extends Devtool {
  /**
   * The debugger's store handle, which its view reads. Usable before the
   * instrumented store boots: dispatches buffer until then.
   */
  readonly handle: DebuggerHandle;
  /**
   * Wrap the config of the store to debug; its types are inferred from the
   * config. Use once.
   */
  readonly instrument: StoreInstrument;
  /**
   * Attach to the store built under this layer, with no change to the
   * store's own layer:
   *
   * ```ts
   * ManagedRuntime.make(appDebugger ? Layer.provide(AppStoreLive, appDebugger.layer) : AppStoreLive)
   * ```
   */
  readonly layer: Layer.Layer<never>;
}

const identity: StoreInstrument = (config) => config;

export function makeDebugger(options: DebuggerOptions = {}): Debugger {
  const now = options.now ?? Date.now;
  // The base is unknown until instrument sees the initial state; nothing
  // reads it before attach replaces the handle.
  const { ref: handle, attach: attachAny } = createStoreRef<
    DebuggerState<unknown, Action>,
    DebuggerAction<unknown, Action>
  >(makeDebuggerState(undefined));

  let used = false;

  const instrument = <S, A extends Action, R>(
    config: StoreConfig<S, A, R>,
  ): StoreConfig<S, A, R> => {
    // One debugger, one store: under `layer`, every makeStore in scope asks.
    if (used) {
      console.warn("katha debugger: already attached to a store; leaving this one uninstrumented");
      return config;
    }
    used = true;
    // The one place the debugger store meets the app's types.
    const ref = handle as unknown as StoreHandle<DebuggerState<S, A>, DebuggerAction<S, A>>;
    const attach = attachAny as unknown as (
      store: Store<DebuggerState<S, A>, DebuggerAction<S, A>>,
    ) => void;
    const userReduce = config.reduce ?? ((s: S) => s);
    // Actions put through the traced ctx, with the trigger they ran under.
    // Anything else on the transition stream came through the handle.
    const fromProcess = new WeakMap<Action, { trigger: Action | undefined }>();
    // Handler lifecycle events go through the handle: synchronous (the
    // combinators report from fiber observers) and buffered until boot.
    let lastHandlerId = 0;
    // The action whose reduction produced each state object processes can
    // read: set where the state is made (the reducer, the fold that releases
    // held actions), so it is there before any process can read the state.
    // The first producer wins: an action that leaves the state as it was did
    // not cause it. States the debugger builds itself (an import's fold, a
    // restore) have no entry, so what a process does about them has no cause.
    const causes = new WeakMap<object, Action>();
    const noteCause = (state: unknown, action: Action) => {
      if (typeof state === "object" && state !== null && !causes.has(state)) {
        causes.set(state, action);
      }
    };
    // The state the debugger last showed the store while live (a restore, a
    // commit, an import) — reached with no transition, so it has no cause,
    // even when it is an older state some action did produce (committing at
    // a past step makes that step's state live again). Cleared when going live
    // releases held actions: those are transitions, and their states have
    // causes.
    let shownByDebugger: unknown;
    const tracer: HandlerTracer = {
      nextId: () => ++lastHandlerId,
      emit: (event) => ref.dispatch({ id: "debugger/handler", data: { event, at: now() } }),
      causeOf: (state) =>
        typeof state === "object" && state !== null && state !== shownByDebugger
          ? causes.get(state)
          : undefined,
    };

    // What processes read through `select` while the store is held — the
    // live state when travel began, plus their own puts since — or
    // `undefined` while live, when they read the store itself. Set by the
    // overrides, in the reducer, so it switches in the same reduction as the
    // store's state: a process never reads a past state, and never misses its
    // own write.
    let frozen: { state: S } | undefined;
    // Whether the store held each action rather than reduce it, in reducer
    // order — the order the recorder takes their transitions in. (Not keyed
    // by action: the same object may be put twice, once held and once not.)
    const heldFlags: boolean[] = [];

    const reduce = (state: S, action: A): S | undefined => {
      if (isOverride<S>(action)) {
        frozen = action.travelling ? (frozen ?? { state }) : undefined;
        if (!action.travelling) shownByDebugger = action.state;
        return action.state;
      }
      if (frozen === undefined) {
        const next = userReduce(state, action);
        if (next !== undefined && next !== state) noteCause(next, action);
        heldFlags.push(false);
        return next;
      }
      // Hold the store at the cursor while travelling. A process still reads
      // its own writes.
      if (fromProcess.has(action)) {
        const next = userReduce(frozen.state, action) ?? frozen.state;
        if (next !== frozen.state) noteCause(next, action);
        frozen.state = next;
      }
      heldFlags.push(true);
      return state;
    };

    const process = (ctx: StoreContext<S, A>) =>
      Effect.gen(function* () {
        // Subscribe first — the startup contract — so no early put is missed.
        const transitions = yield* PubSub.subscribe(ctx.transitions);

        // Not instrumented by `layer` (this fiber may run under it), only by
        // an explicit `instrumentSelf`.
        const debuggerStore = yield* makeStore({
          initialState: makeDebuggerState<S, A>(config.initialState, options.maxAge),
          reduce: makeDebuggerReducer<S, A>(userReduce, config.restore),
          process: (dctx) =>
            Effect.all(
              [syncStore(dctx, ctx), dispatchInto<S, A>(ctx)(dctx), playback<S, A>()(dctx)],
              { discard: true },
            ),
        }).pipe(Effect.provideService(StoreInstrument, options.instrumentSelf ?? identity));
        attach(debuggerStore);

        // What user processes see. While the debugger travels, the store is
        // overridden to past states; processes must not react to that (a
        // query would refetch for a state the user is only looking at). So
        // they get their own transitions and state, held while travelling and
        // caught up on going live — each held action paired with the state
        // its fold produced, as if it had just happened.
        const held: A[] = [];
        const processState = yield* SubscriptionRef.make<S>(config.initialState);
        const processTransitions = yield* PubSub.unbounded<Transition<S, A>>();
        const forward = (action: A, state: S) =>
          Effect.gen(function* () {
            yield* SubscriptionRef.set(processState, state);
            yield* PubSub.publish(processTransitions, { action, state });
          });
        const release = (h: DebuggerState<S, A>) => {
          if (held.length > 0) shownByDebugger = undefined;
          return Effect.forEach(
            held.splice(0),
            (a) => {
              // Folded by the debugger, not the store's reducer: note it here.
              const state = stateOfAction(h, a) ?? liveState(h);
              noteCause(state, a);
              return forward(a, state);
            },
            { discard: true },
          );
        };

        // One fiber records and forwards, so a held action is always recorded
        // before it is released with its recorded state.
        yield* Effect.forkScoped(
          Effect.forever(
            Effect.gen(function* () {
              const { action, state } = yield* PubSub.take(transitions);
              if (isOverride<S>(action)) {
                if (action.travelling) return;
                const h = yield* debuggerStore.select();
                // Going live, or a commit or import while live: catch up, then
                // show processes the new state (without the override action).
                yield* release(h);
                yield* SubscriptionRef.set(processState, action.state);
                return;
              }
              const traced = fromProcess.get(action);
              const source: Source = traced ? "process" : "handle";
              const wasHeld = heldFlags.shift() === true;
              yield* debuggerStore.put({
                id: "debugger/recorded",
                data: {
                  action,
                  state,
                  at: now(),
                  source,
                  ...(traced?.trigger && { trigger: traced.trigger }),
                  ...(wasHeld && { held: true }),
                },
              });
              // Processes are held exactly while the store is.
              if (wasHeld) {
                held.push(action);
                return;
              }
              const h = yield* debuggerStore.select();
              yield* release(h);
              yield* forward(action, state);
            }),
          ),
        );

        const tracedPut = (action: A) =>
          Effect.gen(function* () {
            const trigger = yield* CurrentTrigger;
            fromProcess.set(action, { trigger });
            yield* ctx.put(action);
          });

        const processCtx: StoreContext<S, A> = {
          transitions: processTransitions,
          state: processState,
          // Read-your-writes, as without the debugger: the store's own state
          // while live, the frozen view while travelling. `state` above may
          // lag it, as a store's state stream may lag its `select`.
          select: () =>
            Effect.suspend(() =>
              frozen === undefined ? ctx.select() : Effect.succeed(frozen.state),
            ),
          put: tracedPut,
        };
        yield* config.process(processCtx).pipe(withHandlerTracer(tracer));
      });

    return { ...config, reduce, process };
  };

  return {
    id: "katha-debugger",
    title: "Debugger",
    order: 0,
    load: async () => {
      // The view, and Lit with it, load only now: instrumenting needs neither.
      await import("./debugger-element.ts");
      const element = document.createElement("katha-debugger") as HTMLElement & {
        handle?: DebuggerHandle;
      };
      element.handle = handle;
      return element;
    },
    handle,
    instrument,
    layer: Layer.succeed(StoreInstrument, instrument),
  };
}

/**
 * The debugger store's process: whenever the state it says the store should
 * show differs from what the store holds, override the store's state.
 */
const syncStore = <S, A extends Action>(
  dctx: StoreContext<DebuggerState<S, A>, DebuggerAction<S, A>>,
  target: StoreContext<S, A>,
) =>
  Effect.gen(function* () {
    const queue = yield* PubSub.subscribe(dctx.transitions);
    let shownTravelling = false;
    let previous = yield* dctx.select();
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const { action, state } = yield* PubSub.take(queue);
          const before = previous;
          previous = state;
          // A recording follows the store rather than leading it: the store
          // may already be past the state it carries, and while travelling
          // the store's reducer holds it anyway.
          if (action.id === "debugger/recorded") return;
          const wanted = visibleState(state);
          const travelling = isTravelling(state);
          // Nor does anything that leaves the shown state alone (a handler
          // event): the store may be past the debugger's live state, its
          // latest transitions not yet recorded, and overriding it with that
          // live state would take them back.
          if (wanted === visibleState(before) && travelling === isTravelling(before)) return;
          // Going live onto the state already shown (a commit at the cursor)
          // still needs an override, to release the hold.
          if (wanted === (yield* target.select()) && travelling === shownTravelling) return;
          shownTravelling = travelling;
          const override: Override<S> = { id: OVERRIDE, state: wanted, travelling };
          yield* target.put(override as unknown as A);
        }),
      ),
    );
  });

/**
 * The debugger store's dispatch box: put each `debugger/dispatched` action into
 * the app's store, through its handle as if the UI had dispatched it.
 */
const dispatchInto = <S, A extends Action>(
  target: StoreContext<S, A>,
): Process<DebuggerState<S, A>, DebuggerAction<S, A>> =>
  takeEvery<DebuggerState<S, A>, DebuggerAction<S, A>, "debugger/dispatched", never>(
    ["debugger/dispatched"],
    (action) => target.put(action.data.action as A),
  );

/**
 * The debugger store's playback: from `debugger/playStarted`, step the cursor
 * every `speed` ms (read each tick, so a change applies to the next) until it
 * reaches live, then put `debugger/playStopped`. A stop cancels the run;
 * anything else that ends playback (moving the cursor by hand) ends it by the
 * next tick.
 */
const playback = <S, A extends Action>(): Process<DebuggerState<S, A>, DebuggerAction<S, A>> =>
  takeLatest<
    DebuggerState<S, A>,
    DebuggerAction<S, A>,
    "debugger/playStarted" | "debugger/playStopped",
    never
  >(["debugger/playStarted", "debugger/playStopped"], (action, ctx) =>
    Effect.gen(function* () {
      if (action.id === "debugger/playStopped") return;
      while (true) {
        const { playing, speed } = yield* ctx.select();
        if (!playing) return;
        yield* Effect.sleep(speed);
        const h = yield* ctx.select();
        if (!h.playing) return;
        if (h.cursor === null) {
          yield* ctx.put({ id: "debugger/playStopped" });
          return;
        }
        yield* ctx.put({ id: "debugger/playStepped" });
      }
    }),
  );
