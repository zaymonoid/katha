import type { ActionsOf, Process, Reducer, StateOf } from "@zaymonoid/katha";
import { combineReducers } from "@zaymonoid/katha";
import { initialQueriesState, queriesReducer } from "@zaymonoid/katha/query";
import { Effect } from "effect";
import { categoryTxQuery, userQuery } from "./queries.ts";

type SelectionState = {
  readonly userId: string | null;
  readonly expandedCategories: readonly string[];
};
type SelectionAction = { readonly id: "user/select"; readonly data: string };

const selectionReducer: Reducer<SelectionState, SelectionAction> = (state, action) =>
  action.id === "user/select" ? { ...state, userId: action.data } : undefined;

// --- State, with the queries slice -------------------------------------------

const reduce = combineReducers({
  queries: queriesReducer,
  selection: selectionReducer,
});

type AppState = StateOf<typeof reduce>;
type AppAction = ActionsOf<typeof reduce>;

const initialState: AppState = {
  queries: initialQueriesState,
  selection: { userId: "u1", expandedCategories: [] },
};

// --- Processes, one for each query -------------------------------------------

const rootProcess: Process<AppState, AppAction> = (ctx) =>
  Effect.gen(function* () {
    yield* userQuery.process(ctx);
    yield* categoryTxQuery.process(ctx);
  });

export { initialState, reduce, rootProcess };
