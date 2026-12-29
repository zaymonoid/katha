import { combinators } from "@zaymonoid/katha";
import { Effect } from "effect";
import { ApiClient } from "./api-client.ts";
import type { AppAction, AppState } from "./state.ts";

const { takeLeading } = combinators<AppState, AppAction>();

export const signOut = takeLeading(["session/end"], (_action, ctx) =>
  Effect.gen(function* () {
    const api = yield* ApiClient;
    yield* api.signOut;
    yield* ctx.dispatch({ id: "session/ended" });
  }).pipe(Effect.catch((error) => ctx.dispatch({ id: "session/failed", data: String(error) }))),
);
