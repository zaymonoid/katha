import { type ActionsOf, combineReducers, type StateOf } from "@zaymonoid/katha";
import { initialToastState, toastReducer } from "./toast";

export const reduce = combineReducers({ toasts: toastReducer });

export type AppState = StateOf<typeof reduce>;
export type AppAction = ActionsOf<typeof reduce>;

export const initialState: AppState = { toasts: initialToastState };
