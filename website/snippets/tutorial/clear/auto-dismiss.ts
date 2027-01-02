import { Effect } from "effect";
import { takeEvery } from "./combinators";

export const autoDismiss = takeEvery(["toast/show"], (action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(action.data.durationMs);
    yield* ctx.put({ id: "toast/clear", data: { id: state.toasts.lastId } });
  }),
);
