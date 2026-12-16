/**
 * Instrument a store for debugging.
 *
 * `makeDevtools()` returns a debugger whose own state lives in a katha store
 * (see `history.ts`), and `instrument(config)` to wrap the config of the store
 * under debug. The wrapped store:
 *
 * - records every transition into the debugger store, with where it was put
 *   from and which action's handler put it;
 * - honours an override action, so the debugger can set its state — the only
 *   way time travel, skipping and import reach the store;
 * - reports the lifecycle of every combinator handler (started, ended,
 *   dropped) to the debugger's process monitor;
 * - while the debugger is travelling, holds its state at the cursor: new
 *   actions are recorded (and folded onto live history) but not shown.
 *
 * The debugger runs inside the instrumented store's root process, so it lives
 * and dies with the store's scope.
 *
 * @module
 */

import { Effect, PubSub } from "effect";
import { makeStore } from "../makeStore.ts";
import { createStoreRef } from "../ref.ts";
import type { Action, StoreConfig, StoreContext, StoreHandle } from "../types.ts";
import {
  type DevtoolsAction,
  type DevtoolsState,
  isTravelling,
  makeDevtoolsReducer,
  makeDevtoolsState,
  type Source,
  visibleState,
} from "./history.ts";
import { CurrentTrigger, type HandlerTracer, withHandlerTracer } from "./trace.ts";

/** Id of the action the debugger puts to set the store's state. */
export const OVERRIDE = "@@katha/devtools/override";

interface Override<S> {
  readonly id: typeof OVERRIDE;
  readonly state: S;
}

const isOverride = <S>(a: Action): a is Override<S> => a.id === OVERRIDE;

export interface DevtoolsOptions {
  /** Steps kept before the oldest is folded into the base. Default 500. */
  readonly maxAge?: number;
  /** Clock for step timestamps. Default `Date.now`. */
  readonly now?: () => number;
}

export interface Devtools<S, A extends Action> {
  /**
   * The debugger's store handle — hand it to a panel or bridge. Usable before
   * the instrumented store boots: puts buffer until then.
   */
  readonly handle: StoreHandle<DevtoolsState<S, A>, DevtoolsAction<S, A>>;
  /** Wrap the config of the store to debug. Use once. */
  readonly instrument: <R>(config: StoreConfig<S, A, R>) => StoreConfig<S, A, R>;
}

export function makeDevtools<S, A extends Action>(options: DevtoolsOptions = {}): Devtools<S, A> {
  const now = options.now ?? Date.now;
  // The base is unknown until instrument sees the initial state; nothing
  // reads it before attach replaces the handle.
  const { ref, attach } = createStoreRef<DevtoolsState<S, A>, DevtoolsAction<S, A>>(
    makeDevtoolsState<S, A>(undefined as S, options.maxAge),
  );

  const instrument = <R>(config: StoreConfig<S, A, R>): StoreConfig<S, A, R> => {
    const userReduce = config.reduce ?? ((s: S) => s);
    // Actions put through the traced ctx, with the trigger they ran under.
    // Anything else on the transition stream came through the handle.
    const fromProcess = new WeakMap<Action, { trigger: Action | undefined }>();
    // Handler lifecycle events go through the handle: synchronous (the
    // combinators report from fiber observers) and buffered until boot.
    let lastHandlerId = 0;
    const tracer: HandlerTracer = {
      nextId: () => ++lastHandlerId,
      emit: (event) => ref.put({ id: "devtools/handler", data: { event, at: now() } }),
    };

    const reduce = (state: S, action: A): S | undefined => {
      if (isOverride<S>(action)) return action.state;
      // Hold the store at the cursor while travelling.
      if (isTravelling(ref.getState())) return state;
      return userReduce(state, action);
    };

    const process = (ctx: StoreContext<S, A>) =>
      Effect.gen(function* () {
        // Subscribe first — the startup contract — so no early put is missed.
        const transitions = yield* PubSub.subscribe(ctx.transitions);

        const debuggerStore = yield* makeStore({
          initialState: makeDevtoolsState<S, A>(config.initialState, options.maxAge),
          reduce: makeDevtoolsReducer<S, A>(userReduce),
          process: (dctx) => syncStore(dctx, ctx),
        });
        attach(debuggerStore);

        yield* Effect.forkScoped(
          Effect.forever(
            Effect.gen(function* () {
              const { action, state } = yield* PubSub.take(transitions);
              if (isOverride(action)) return;
              const traced = fromProcess.get(action);
              const source: Source = traced ? "process" : "handle";
              yield* debuggerStore.put({
                id: "devtools/recorded",
                data: {
                  action,
                  state,
                  at: now(),
                  source,
                  ...(traced?.trigger && { trigger: traced.trigger }),
                },
              });
            }),
          ),
        );

        const tracedPut = (action: A) =>
          Effect.gen(function* () {
            const trigger = yield* CurrentTrigger;
            fromProcess.set(action, { trigger });
            yield* ctx.put(action);
          });

        yield* config.process({ ...ctx, put: tracedPut }).pipe(withHandlerTracer(tracer));
      });

    return { initialState: config.initialState, reduce, process };
  };

  return { handle: ref, instrument };
}

/**
 * The debugger store's process: whenever the state it says the store should
 * show differs from what the store holds, override the store's state.
 */
const syncStore = <S, A extends Action>(
  dctx: StoreContext<DevtoolsState<S, A>, DevtoolsAction<S, A>>,
  target: StoreContext<S, A>,
) =>
  Effect.gen(function* () {
    const queue = yield* PubSub.subscribe(dctx.transitions);
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const { action, state } = yield* PubSub.take(queue);
          // A recording follows the store rather than leading it: the store
          // may already be past the state it carries, and while travelling
          // the store's reducer holds it anyway.
          if (action.id === "devtools/recorded") return;
          const wanted = visibleState(state);
          if (wanted === (yield* target.select())) return;
          const override: Override<S> = { id: OVERRIDE, state: wanted };
          yield* target.put(override as unknown as A);
        }),
      ),
    );
  });
