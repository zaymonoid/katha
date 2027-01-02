/** One app with queries, mutations and toasts, shared by the UI and query examples. */
import { type ActionsOf, combineReducers, createStoreRef, type StateOf } from "@zaymonoid/katha";
import {
  defineMutation,
  defineQuery,
  initialQueriesState,
  queriesReducer,
} from "@zaymonoid/katha/query";
import { Data, Effect } from "effect";
import { initialToastState, toastReducer } from "./toast";

export type User = { readonly id: string; readonly name: string };
export type Transaction = {
  readonly id: string;
  readonly category: string;
  readonly amount: number;
};
export type Invitation = { readonly id: string; readonly email: string };

export class ApiError extends Data.TaggedError("ApiError")<{ readonly message: string }> {}

export const fetchUser = (id: string): Effect.Effect<User, ApiError> =>
  Effect.succeed({ id, name: "Ada" });

export const fetchTransactions = (
  category: string,
): Effect.Effect<readonly Transaction[], ApiError> =>
  Effect.succeed([{ id: "t1", category, amount: 12 }]);

export const api = {
  updateUser: (_: { id: string; name: string }): Effect.Effect<void, ApiError> => Effect.void,
  addTransaction: (_: { category: string; tx: Transaction }): Effect.Effect<void, ApiError> =>
    Effect.void,
  moveTransaction: (_: {
    tx: Transaction;
    from: string;
    to: string;
  }): Effect.Effect<void, ApiError> => Effect.void,
};

type SelectionState = {
  readonly userId: string | null;
  readonly expandedCategories: readonly string[];
};
type SelectionAction =
  | { readonly id: "user/select"; readonly data: string }
  | {
      readonly id: "profile/submit";
      readonly data: { readonly id: string; readonly name: string };
    };

export const selectionReducer = (
  state: SelectionState,
  action: SelectionAction,
): SelectionState | undefined =>
  action.id === "user/select" ? { ...state, userId: action.data } : undefined;

export const reduce = combineReducers({
  queries: queriesReducer,
  selection: selectionReducer,
  toasts: toastReducer,
});

export type AppState = StateOf<typeof reduce>;
export type AppAction = ActionsOf<typeof reduce>;

export const initialState: AppState = {
  queries: initialQueriesState,
  selection: { userId: "u1", expandedCategories: [] },
  toasts: initialToastState,
};

export const userQuery = defineQuery("user", ({ selection }: AppState) =>
  selection.userId ? { key: selection.userId, fetch: fetchUser(selection.userId) } : null,
);

export const categoryTxQuery = defineQuery("categoryTx", ({ selection }: AppState) =>
  selection.expandedCategories.map((category) => ({
    key: category,
    fetch: fetchTransactions(category),
  })),
);

/** The sum of the transactions in each category. */
export const totalsQuery = defineQuery("totals", (_: AppState) => ({
  key: "all",
  fetch: Effect.succeed<Readonly<Record<string, number>>>({ groceries: 12 }),
}));

export const invitationsQuery = defineQuery("invitations", (_: AppState) => ({
  key: "all",
  fetch: Effect.succeed<readonly Invitation[]>([]),
}));

export const updateUser = defineMutation("updateUser", {
  query: userQuery,
  run: (vars: { id: string; name: string }) => api.updateUser(vars),
  optimistic: (user, vars) => ({ ...user, name: vars.name }),
});

export const { ref: store, attach } = createStoreRef<AppState, AppAction>(initialState);
