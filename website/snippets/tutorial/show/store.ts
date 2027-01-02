import type { Store } from "@zaymonoid/katha";
import { createStoreRef, makeStore } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import type { AppAction, AppState } from "./state";
import { initialState, reduce } from "./state";

class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({
    initialState,
    reduce,
    process: () => Effect.void, // no processes yet
  }),
);

export const { ref: store, attach } = createStoreRef<AppState, AppAction>(initialState);

const runtime = ManagedRuntime.make(AppStoreLive);

runtime
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
