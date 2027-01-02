import { type ActionsOf, combineReducers, type StateOf } from "@zaymonoid/katha";
import { initialQueriesState, queriesReducer } from "@zaymonoid/katha/query";
import { inboxReducer, initialInboxState } from "../features/inbox/inbox.ts";

export const reduce = combineReducers({
  queries: queriesReducer,
  inbox: inboxReducer,
});

export type AppState = StateOf<typeof reduce>;
export type AppAction = ActionsOf<typeof reduce>;

export const initialState: AppState = {
  queries: initialQueriesState,
  inbox: initialInboxState,
};
