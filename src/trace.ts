/**
 * Causality tracing — which action's handler put which action.
 *
 * Combinators run each handler with {@linkcode CurrentTrigger} set to the
 * action that triggered it. A put made inside the handler, however deep, can
 * read it back, so the debugger can draw "A → saga → B" chains the way
 * redux-saga's monitor does — without the user annotating anything.
 *
 * These are the hooks core leaves for tooling: Effect references that cost one
 * read when nothing is listening. They live in core, not under `devtools/`, so
 * the dependency runs one way — the debugger (`@zaymonoid/katha/devtools`)
 * imports core, and an app that never imports it never bundles it.
 *
 * @module
 */

import { Context, Effect } from "effect";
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

/** The combinator that forked a handler. */
export type HandlerKind = "takeEvery" | "takeLatest" | "takeLeading" | "debounce";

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
    }
  | { readonly type: "ended"; readonly id: number; readonly outcome: HandlerOutcome }
  | {
      readonly type: "dropped";
      readonly id: number;
      readonly kind: HandlerKind;
      readonly trigger: Action;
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
}

/**
 * The tracer combinators report to. Unset by default, so an untraced store
 * pays one reference read per trigger and nothing else.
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
 * {@linkcode withTrigger}, but only while a debugger is listening (a handler
 * tracer is installed). Otherwise `effect` runs as is: one reference read.
 */
export const withTriggerIfTraced =
  (trigger: Action) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.gen(function* () {
      const tracer = yield* CurrentHandlerTracer;
      return yield* tracer ? withTrigger(trigger)(effect) : effect;
    });
