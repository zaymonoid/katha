import { createStoreRef, makeStore, type Process, type Store } from "@zaymonoid/katha";
import { makeRestoredState } from "@zaymonoid/katha/query";
import { Context, Effect, Layer } from "effect";
import type { MailApi } from "../features/inbox/api.ts";
import { inboxProcess } from "../features/inbox/process.ts";
import { type AppAction, type AppState, initialState, reduce } from "./state.ts";

const rootProcess: Process<AppState, AppAction, MailApi> = (ctx) =>
  Effect.gen(function* () {
    yield* inboxProcess(ctx);
  }).pipe(Effect.tapCause((cause) => Effect.logError("Root process failed", cause)));

export class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

// `restore` cleans up queries and mutations caught mid-flight when a debugger
// imports or commits a state.
export const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess, restore: makeRestoredState }),
);

export const { ref: store, attach } = createStoreRef<AppState, AppAction>(initialState);
