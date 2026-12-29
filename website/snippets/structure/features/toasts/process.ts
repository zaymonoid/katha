import { Effect } from "effect";
import { takeEvery } from "../../store/combinators.ts";

export const toastProcess = takeEvery(["toast/show"], (_action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep("3 seconds");
    yield* ctx.dispatch({ id: "toast/clear", data: { id: state.toasts.lastId } });
  }),
);
