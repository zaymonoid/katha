import { Effect } from "effect";
import { takeEvery } from "./combinators";

const stepMs = 50;

export const autoDismiss = takeEvery(["toast/show"], (action, ctx, state) =>
  Effect.gen(function* () {
    const id = state.toasts.lastId; // the toast that this action added
    let leftMs = action.data.durationMs;

    while (leftMs > 0) {
      yield* Effect.sleep(stepMs);
      const { toasts } = yield* ctx.select();
      const toast = toasts.items.find((toast) => toast.id === id);
      if (!toast) return; // closed
      if (!toast.held) leftMs -= stepMs;
    }

    yield* ctx.put({ id: "toast/clear", data: { id } });
  }),
);
