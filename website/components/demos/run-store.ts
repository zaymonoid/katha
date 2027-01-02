import {
  type Action,
  makeStore,
  type StoreConfig,
  type StoreHandle,
  StoreInstrument,
} from "@zaymonoid/katha";
import { type Debugger, makeDebugger } from "@zaymonoid/katha/debugger";
import { Effect, Exit, Scope } from "effect";

export interface RunningStore<S, A extends Action> {
  readonly handle: StoreHandle<S, A>;
  readonly appDebugger: Debugger;
  /** Interrupts every process of the store. */
  readonly stop: () => void;
}

/** Start a store outside Effect, with a debugger that records it from the first action. */
export const runStore = async <S, A extends Action>(
  config: StoreConfig<S, A, never>,
): Promise<RunningStore<S, A>> => {
  const scope = Scope.makeUnsafe();
  const appDebugger = makeDebugger();
  const { handle } = await Effect.runPromise(
    makeStore(config).pipe(
      Effect.provideService(StoreInstrument, appDebugger.instrument),
      Scope.provide(scope),
    ),
  );
  return {
    handle,
    appDebugger,
    stop: () => {
      Effect.runFork(Scope.close(scope, Exit.void));
    },
  };
};
