/** The process the tutorial writes and the toast demo runs. */
import { combinators } from "@zaymonoid/katha";
import { Effect } from "effect";
import type { ToastAction, ToastState } from "./toast";

const { takeEvery } = combinators<ToastState, ToastAction>();

export const toastProcess = takeEvery(["toast/show"], (action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(action.data.duration);
    yield* ctx.dispatch({ id: "toast/clear", data: { id: state.lastId } });
  }),
);
