/** The process that the toast timeline runs. The tutorial builds on this version. */
import { combinators } from "@zaymonoid/katha";
import { Effect } from "effect";
import type { ToastAction, ToastState } from "./toast";

const { takeEvery } = combinators<ToastState, ToastAction>();

export const autoDismiss = takeEvery(["toast/show"], (action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(action.data.durationMs);
    yield* ctx.put({ id: "toast/clear", data: { id: state.lastId } });
  }),
);
