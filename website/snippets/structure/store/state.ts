import { type ActionsOf, combineReducers, type StateOf } from "@zaymonoid/katha";
import { initialQueriesState, queriesReducer } from "@zaymonoid/katha/query";
import { initialSessionState, sessionReducer } from "../features/session/session.ts";
import { initialToastState, toastReducer } from "../features/toasts/toasts.ts";

export const reduce = combineReducers({
  queries: queriesReducer,
  session: sessionReducer,
  toasts: toastReducer,
});

export type AppState = StateOf<typeof reduce>;
export type AppAction = ActionsOf<typeof reduce>;

export const initialState: AppState = {
  queries: initialQueriesState,
  session: initialSessionState,
  toasts: initialToastState,
};
