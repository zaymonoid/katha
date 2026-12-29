import { makeStore, type Process, type Store } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { ApiClient, ApiError, type User } from "./api-client.ts";
import { signOut } from "./sign-out.ts";
import { type AppAction, type AppState, initialState, reduce } from "./state.ts";
import { updateUser, userQuery } from "./user.ts";

const request = (path: string, init?: RequestInit) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(path, { ...init, signal });
      if (!response.ok) throw new Error(`status ${response.status}`);
      return response;
    },
    catch: (error) => new ApiError({ message: String(error) }),
  });

const ApiClientLive = Layer.succeed(ApiClient, {
  fetchUser: (id) =>
    request(`/api/users/${encodeURIComponent(id)}`).pipe(
      Effect.flatMap((response) =>
        Effect.tryPromise({
          try: () => response.json() as Promise<User>,
          catch: (error) => new ApiError({ message: String(error) }),
        }),
      ),
    ),
  updateUser: (user) =>
    request(`/api/users/${encodeURIComponent(user.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(user),
    }).pipe(Effect.asVoid),
  signOut: request("/api/session", { method: "DELETE" }).pipe(Effect.asVoid),
});

const rootProcess: Process<AppState, AppAction, ApiClient> = (ctx) =>
  Effect.gen(function* () {
    yield* signOut(ctx);
    yield* userQuery.process(ctx);
    yield* updateUser.process(ctx);
  });

class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

export const runtime = ManagedRuntime.make(AppStoreLive.pipe(Layer.provide(ApiClientLive)));
