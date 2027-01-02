/**
 * Causality tracing — which action's handler put which action.
 *
 * Combinators run each handler with {@linkcode CurrentTrigger} set to the
 * action that triggered it. A put made inside the handler, however deep, can
 * read it back, so the debugger can draw "A → saga → B" chains the way
 * redux-saga's monitor does — without the user annotating anything.
 *
 * These are the hooks core leaves for tooling: Effect references that cost one
 * read when nothing is listening. They live in core, not under `src/devtools/`, so
 * the dependency runs one way — the debugger (`@zaymonoid/katha/debugger`)
 * imports core, and an app that never imports it never bundles it.
 *
 * @module
 */

import { type Cause, Context, Effect, type Exit, type Fiber } from "effect";
import { PACKAGE_NAME } from "./package.ts";
import type { Action } from "./types.ts";

/** The action whose handler the current fiber is running, if any. */
export const CurrentTrigger: Context.Reference<Action | undefined> = Context.Reference<
  Action | undefined
>(`${PACKAGE_NAME}/CurrentTrigger`, { defaultValue: () => undefined });

/** Run `effect` as the handler of `trigger`. Forked fibers inherit it. */
export const withTrigger =
  (trigger: Action) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.provideService(effect, CurrentTrigger, trigger);

// ---------------------------------------------------------------------------
// Handler lifecycle
// ---------------------------------------------------------------------------

/**
 * What forked a handler: a combinator, or katha/query (`query` for a fetch the
 * reconciler started, `mutation` for a mutation's run).
 */
export type HandlerKind =
  "takeEvery" | "takeLatest" | "takeLeading" | "debounce" | "query" | "mutation";

/** How a handler run ended. */
export type HandlerOutcome = "completed" | "failed" | "interrupted";

/**
 * One event in a handler's life, as plain data. A run is `started` then
 * `ended`; a trigger the combinator chose not to handle is `dropped` instead
 * (takeLeading while busy, debounce superseded while waiting).
 */
export type HandlerEvent =
  | {
      readonly type: "started";
      readonly id: number;
      readonly kind: HandlerKind;
      readonly trigger: Action;
      /** What the run is for, when the kind and trigger don't say (`query:key`, a mutation's name). */
      readonly label?: string;
    }
  | {
      readonly type: "ended";
      readonly id: number;
      readonly outcome: HandlerOutcome;
      /** Why a `failed` run failed: the raw cause, for a debugger to render (`Cause.pretty`). */
      readonly cause?: Cause.Cause<unknown>;
    }
  | {
      readonly type: "dropped";
      readonly id: number;
      readonly kind: HandlerKind;
      readonly trigger: Action;
      readonly label?: string;
    };

/**
 * Receives handler lifecycle events. Synchronous on purpose: `ended` is
 * reported from a fiber observer, which also sees a fiber interrupted before
 * it ever ran.
 */
export interface HandlerTracer {
  /** A fresh id, unique for this tracer. */
  readonly nextId: () => number;
  readonly emit: (event: HandlerEvent) => void;
  /**
   * The action whose reduction produced `state`, if the tracer knows. A
   * process that reacts to state rather than to an action — katha/query's
   * reconciler — runs under it, so what it puts links back to that action.
   */
  readonly causeOf?: (state: unknown) => Action | undefined;
}

/**
 * The tracer combinators and katha/query report to. Unset by default, so an
 * untraced store pays one reference read per trigger (combinators) or per
 * process start (katha/query) and nothing else.
 */
export const CurrentHandlerTracer: Context.Reference<HandlerTracer | undefined> = Context.Reference<
  HandlerTracer | undefined
>(`${PACKAGE_NAME}/CurrentHandlerTracer`, {
  defaultValue: () => undefined,
});

/** Run `effect` with handler lifecycle events reported to `tracer`. */
export const withHandlerTracer =
  (tracer: HandlerTracer) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.provideService(effect, CurrentHandlerTracer, tracer);

/**
 * Fork a run with `fork` and report it to `tracer`: `started` before the fork,
 * `ended` with `outcome(exit)` from a fiber observer — which also sees a fiber
 * interrupted before it ever ran.
 */
export const forkReported = <A, E, R>(
  tracer: HandlerTracer,
  run: { readonly kind: HandlerKind; readonly trigger: Action; readonly label?: string },
  fork: Effect.Effect<Fiber.Fiber<A, E>, never, R>,
  outcome: (exit: Exit.Exit<A, E>) => HandlerOutcome,
): Effect.Effect<Fiber.Fiber<A, E>, never, R> =>
  Effect.gen(function* () {
    const id = tracer.nextId();
    tracer.emit({ type: "started", id, ...run });
    const fiber = yield* fork;
    fiber.addObserver((exit) => tracer.emit({ type: "ended", id, outcome: outcome(exit) }));
    return fiber;
  });
