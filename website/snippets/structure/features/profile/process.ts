import type { Process } from "@zaymonoid/katha";
import { MutationActionId } from "@zaymonoid/katha/query";
import { Effect } from "effect";
import { takeEvery } from "../../store/combinators.ts";
import type { AppAction, AppState } from "../../store/state.ts";
import type { ProfileApi } from "./api.ts";
import { updateUser } from "./mutations.ts";
import { userQuery } from "./queries.ts";

const confirmSave = takeEvery([MutationActionId.success], (action, ctx) =>
  action.data.name === updateUser.name
    ? ctx.put({ id: "toast/show", data: { message: "Profile saved" } })
    : Effect.void,
);

export const profileProcess: Process<AppState, AppAction, ProfileApi> = (ctx) =>
  Effect.gen(function* () {
    yield* userQuery.process(ctx);
    yield* updateUser.process(ctx);
    yield* confirmSave(ctx);
  });
