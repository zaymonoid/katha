import { type ActionsOf, combineReducers, type Reducer, type StateOf } from "@zaymonoid/katha";
import { initialQueriesState, queriesReducer } from "@zaymonoid/katha/query";

type SessionState = { readonly userId: string | null; readonly error: string | null };
type SessionAction =
  | { readonly id: "session/end" }
  | { readonly id: "session/ended" }
  | { readonly id: "session/failed"; readonly data: string };

const sessionReducer: Reducer<SessionState, SessionAction> = (state, action) => {
  switch (action.id) {
    case "session/ended":
      return { userId: null, error: null };
    case "session/failed":
      return { ...state, error: action.data };
    default:
      return undefined;
  }
};

export const reduce = combineReducers({ queries: queriesReducer, session: sessionReducer });

export type AppState = StateOf<typeof reduce>;
export type AppAction = ActionsOf<typeof reduce>;

export const initialState: AppState = {
  queries: initialQueriesState,
  session: { userId: "u1", error: null },
};
