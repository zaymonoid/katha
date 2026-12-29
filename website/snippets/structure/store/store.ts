import { createStoreRef, makeStore, type Process, type Store } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { profileProcess } from "../features/profile/process.ts";
import { toastProcess } from "../features/toasts/process.ts";
import { type AppAction, type AppState, initialState, reduce } from "./state.ts";

const rootProcess: Process<AppState, AppAction> = (ctx) =>
  Effect.gen(function* () {
    yield* toastProcess(ctx);
    yield* profileProcess(ctx);
  }).pipe(Effect.tapCause((cause) => Effect.logError("Root process failed", cause)));

export const { ref: store, attach } = createStoreRef<AppState, AppAction>(initialState);

class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

export const runtime = ManagedRuntime.make(AppStoreLive);

runtime
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
