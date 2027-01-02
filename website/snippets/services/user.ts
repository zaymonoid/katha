import { defineMutation, defineQuery } from "@zaymonoid/katha/query";
import { Effect } from "effect";
import { ApiClient, type User } from "./api-client.ts";
import type { AppState } from "./state.ts";

export const userQuery = defineQuery("user", ({ session }: AppState) => {
  const { userId } = session;
  if (userId === null) return null;
  return {
    key: userId,
    fetch: Effect.gen(function* () {
      const api = yield* ApiClient;
      return yield* api.fetchUser(userId);
    }),
  };
});

export const updateUser = defineMutation("updateUser", {
  query: userQuery,
  run: (user: User) =>
    Effect.gen(function* () {
      const api = yield* ApiClient;
      yield* api.updateUser(user);
    }),
});
