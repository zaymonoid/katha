import { type Action, makeStore, type StoreConfig, type StoreHandle } from "@zaymonoid/katha";
import { Effect, Exit, Scope } from "effect";

/** Start a store outside Effect. `stop` interrupts every process of the store. */
export const runStore = async <S, A extends Action>(config: StoreConfig<S, A, never>) => {
  const scope = Scope.makeUnsafe();
  const { handle } = await Effect.runPromise(makeStore(config).pipe(Scope.provide(scope)));
  return {
    handle: handle as StoreHandle<S, A>,
    stop: () => {
      Effect.runFork(Scope.close(scope, Exit.void));
    },
  };
};
