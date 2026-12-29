import type { Store } from "@zaymonoid/katha";
import { createStoreRef, makeStore } from "@zaymonoid/katha";
import { Context, Layer, ManagedRuntime } from "effect";
import type { ToastAction, ToastState } from "./toast";
import { initialToastState, toastReducer } from "./toast";
import { toastProcess } from "./toast-process";

class ToastStore extends Context.Service<ToastStore, Store<ToastState, ToastAction>>()(
  "ToastStore",
) {}

const ToastStoreLive = Layer.effect(
  ToastStore,
  makeStore({
    initialState: initialToastState,
    reduce: toastReducer,
    process: toastProcess,
  }),
);

export const { ref: store, attach } = createStoreRef<ToastState, ToastAction>(initialToastState);

const runtime = ManagedRuntime.make(ToastStoreLive);

runtime
  .runPromise(ToastStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
