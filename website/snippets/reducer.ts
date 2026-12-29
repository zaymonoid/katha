import { combineReducers, type Reducer } from "@zaymonoid/katha";
import { toastReducer } from "./toast";

type User = { readonly id: string; readonly name: string };
type SessionState = { readonly user: User | null };
type SessionAction =
  | { readonly id: "session/started"; readonly data: { readonly user: User } }
  | { readonly id: "session/ended" };

const sessionReducer: Reducer<SessionState, SessionAction> = (_state, action) => {
  switch (action.id) {
    case "session/started":
      return { user: action.data.user };
    case "session/ended":
      return { user: null };
    default:
      return undefined;
  }
};

export const reduce = combineReducers({
  session: sessionReducer,
  toasts: toastReducer,
});
