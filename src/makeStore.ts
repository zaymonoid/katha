/**
 * Store factory — creates an Effect-TS store with saga-style process coordination.
 *
 * Returns a `Store<S, A>` containing both Effect-side internals (for processes)
 * and a pre-built `StoreHandle` (for UI code). The consumer never bridges
 * Effect ↔ imperative themselves.
 */

import {
  Context,
  Effect,
  PubSub,
  Queue,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import { isFailure, isolate, logFailure } from "./defects.ts";
import { PACKAGE_NAME } from "./package.ts";
import type { Action, Store, StoreConfig, StoreContext, StoreHandle, Transition } from "./types.ts";

const COMMAND_QUEUE_CAPACITY = 8_192; // power of 2 for Effect Queue internals

/** Wraps a store's config before {@linkcode makeStore} builds it. */
export type StoreInstrument = <S, A extends Action, R>(
  config: StoreConfig<S, A, R>,
) => StoreConfig<S, A, R>;

/**
 * The instrument every {@linkcode makeStore} in scope applies to its config —
 * the identity unless a layer provides one, as `makeDevtools().layer` does.
 * This is how tooling attaches to a store without the store's own layer
 * knowing: provide it, or don't.
 */
export const StoreInstrument: Context.Reference<StoreInstrument> =
  Context.Reference<StoreInstrument>(`${PACKAGE_NAME}/StoreInstrument`, {
    defaultValue: () => (config) => config,
  });

/**
 * Call every listener with `state`, returning whatever the throwing ones threw;
 * a throw never skips the rest.
 *
 * Plain JS on purpose: this is the hottest loop in the store (listeners x
 * puts), and an Effect per listener cost over 10x the call itself. The pass
 * therefore never yields: many hundreds of slow listeners block the thread
 * until all have run. If that shows up in practice, yield on a time budget — at
 * the cost of some listeners seeing a new state before others.
 *
 * Iterates a snapshot: a listener subscribed mid-pass already got the state
 * from handle.subscribe, and live Set iteration would call it again. The
 * membership check, made as each listener is reached, skips one unsubscribed
 * mid-pass.
 */
const notify = <S>(listeners: ReadonlySet<(state: S) => void>, state: S): unknown[] => {
  const thrown: unknown[] = [];
  for (const fn of [...listeners]) {
    if (!listeners.has(fn)) continue;
    try {
      fn(state);
    } catch (e) {
      thrown.push(e);
    }
  }
  return thrown;
};

export function makeStore<S, A extends Action, R>(
  config: StoreConfig<S, A, R>,
): Effect.Effect<Store<S, A>, never, R | Scope.Scope> {
  return Effect.gen(function* () {
    const instrument = yield* StoreInstrument;
    const instrumented = instrument(config);
    const state = yield* SubscriptionRef.make<S>(instrumented.initialState);
    const transitions = yield* PubSub.unbounded<Transition<S, A>>();

    // Reduce + publish must be atomic: serialised so the transition stream's
    // order matches reducer order, and uninterruptible so an interrupted put
    // can't change state without publishing. Waiting for the permit stays
    // interruptible. The serialisation is also what makes each transition
    // exact: the state paired with an action is the one its own reduction
    // produced, never a later one. Each action is published once, as a
    // transition — subscribers that only want the action take `.action`.
    // A throwing reducer is logged here, whoever called put — a saga's ctx.put
    // runs in a forked fiber whose death Effect would not report — and
    // re-raised so Effect callers still see it.
    const putLock = yield* Semaphore.make(1);
    const reduce = instrumented.reduce;
    const put = (action: A): Effect.Effect<void> =>
      Semaphore.withPermit(
        putLock,
        Effect.uninterruptible(
          Effect.gen(function* () {
            const next = reduce
              ? yield* SubscriptionRef.updateAndGet(state, (s) => reduce(s, action) ?? s)
              : yield* SubscriptionRef.get(state);
            yield* PubSub.publish(transitions, { action, state: next });
          }),
        ),
      ).pipe(logFailure(`Store put ${action.id} failed`));

    const select = (): Effect.Effect<S> => SubscriptionRef.get(state);

    const ctx: StoreContext<S, A> = { transitions, state, put, select };

    // Imperative broadcaster for the handle
    let current: S = instrumented.initialState;
    const listeners = new Set<(state: S) => void>();
    const isolateListener = isolate("Store listener failed");

    // Start immediately so `changes` emits the initial state before any
    // handle.subscribe — otherwise new listeners would see it twice.
    yield* Effect.forkScoped(
      SubscriptionRef.changes(state).pipe(
        Stream.runForEach((s) =>
          Effect.suspend(() => {
            current = s;
            // A throwing listener is logged and must not end this fiber, or
            // the handle would silently stop updating.
            return Effect.forEach(notify(listeners, s), (e) => isolateListener(Effect.die(e)), {
              discard: true,
            });
          }),
        ),
      ),
      { startImmediately: true },
    );

    // Fork the single root process. Start it immediately, and before the
    // command loop, so its synchronous setup (PubSub subscriptions from
    // takeEvery & co, mutation listeners) runs to its first suspension before
    // makeStore returns — otherwise an early handle.dispatch (e.g. createStoreRef's
    // flush on attach) is reduced and published with no saga listening.
    // This is the startup contract documented on `Process`: subscribe before
    // awaiting anything async. Setup long enough to hit the scheduler's op
    // budget (MaxOpsBeforeYield) yields, and a subscription made in a forked
    // child runs later still, but both are queued ahead of the command loop's
    // first run — scheduler FIFO covers handle.dispatch. It does not cover an
    // Effect-side store.put right after makeStore: that reduces and publishes
    // in the caller's fiber, so only the root's initial synchronous slice is
    // guaranteed to have subscribed.
    yield* Effect.forkScoped(instrumented.process(ctx), { startImmediately: true });

    const commandQueue = yield* Queue.bounded<A>(COMMAND_QUEUE_CAPACITY);

    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const action = yield* Queue.take(commandQueue);
          // A throwing reducer drops only its own action (state unchanged,
          // nothing published) — it must not end the loop and every later put.
          // put has already logged it, so swallow without logging again.
          yield* put(action).pipe(Effect.catchCauseIf(isFailure, () => Effect.void));
        }),
      ),
    );

    const dispatch = (action: A): void => {
      if (!Queue.offerUnsafe(commandQueue, action)) {
        throw new Error(
          `Store command queue is full (${COMMAND_QUEUE_CAPACITY} pending actions) — this is probably a bug. ` +
            "Are you dispatching in a tight loop?",
        );
      }
    };

    const handle: StoreHandle<S, A> = {
      dispatch,
      put: dispatch,
      subscribe: (fn: (state: S) => void): (() => void) => {
        const alreadySubscribed = listeners.has(fn);
        listeners.add(fn);
        try {
          fn(current);
        } catch (e) {
          // Subscribing is all-or-nothing: the caller gets no unsub back, so a
          // listener left in place could never be removed.
          if (!alreadySubscribed) listeners.delete(fn);
          throw e;
        }
        return () => listeners.delete(fn);
      },
      getState: () => current,
    };

    return { put, select, transitions, state, handle };
  });
}
