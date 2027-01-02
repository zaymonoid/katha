import { createStoreRef, makeStore, type Process, type Store } from "@zaymonoid/katha";
import { Context, Effect, Layer } from "effect";
import type { ProfileApi } from "../features/profile/api.ts";
import { profileProcess } from "../features/profile/process.ts";
import { autoDismiss } from "../features/toasts/process.ts";
import { type AppAction, type AppState, initialState, reduce } from "./state.ts";

const rootProcess: Process<AppState, AppAction, ProfileApi> = (ctx) =>
  Effect.gen(function* () {
    yield* autoDismiss(ctx);
    yield* profileProcess(ctx);
  }).pipe(Effect.tapCause((cause) => Effect.logError("Root process failed", cause)));

export class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

export const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

export const { ref: store, attach } = createStoreRef<AppState, AppAction>(initialState);
