/**
 * Causality tracing — which action's handler put which action.
 *
 * Combinators run each handler with {@linkcode CurrentTrigger} set to the
 * action that triggered it. A put made inside the handler, however deep, can
 * read it back, so the debugger can draw "A → saga → B" chains the way
 * redux-saga's monitor does — without the user annotating anything.
 *
 * @module
 */

import { Context, Effect } from "effect";
import type { Action } from "../types.ts";

/** The action whose handler the current fiber is running, if any. */
export const CurrentTrigger: Context.Reference<Action | undefined> = Context.Reference<
  Action | undefined
>("katha/CurrentTrigger", { defaultValue: () => undefined });

/** Run `effect` as the handler of `trigger`. Forked fibers inherit it. */
export const withTrigger =
  (trigger: Action) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.provideService(effect, CurrentTrigger, trigger);
