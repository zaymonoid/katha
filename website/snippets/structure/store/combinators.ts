import { combinators } from "@zaymonoid/katha";
import type { AppAction, AppState } from "./state.ts";

export const { takeEvery, takeLatest, takeLeading, debounce } = combinators<AppState, AppAction>();
