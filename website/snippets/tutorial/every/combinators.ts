import { combinators } from "@zaymonoid/katha";
import type { ToastAction, ToastState } from "./toast";

export const { takeEvery, takeLatest, takeLeading, debounce } = combinators<
  ToastState,
  ToastAction
>();
