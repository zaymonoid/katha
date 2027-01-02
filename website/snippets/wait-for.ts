import type { Action, Store } from "@zaymonoid/katha";
import { Effect, Stream, SubscriptionRef } from "effect";

export const waitFor = <S, A extends Action>(
  store: Store<S, A>,
  predicate: (state: S) => boolean,
): Effect.Effect<S> =>
  SubscriptionRef.changes(store.state).pipe(
    Stream.filter(predicate),
    Stream.runHead,
    Effect.flatMap(Effect.fromOption),
    Effect.orDie,
  );
