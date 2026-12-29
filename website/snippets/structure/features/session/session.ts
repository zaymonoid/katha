import type { Reducer } from "@zaymonoid/katha";

export type SessionState = { readonly userId: string | null };
export type SessionAction = {
  readonly id: "session/started";
  readonly data: { readonly userId: string };
};

export const initialSessionState: SessionState = { userId: null };

export const sessionReducer: Reducer<SessionState, SessionAction> = (_state, action) =>
  action.id === "session/started" ? { userId: action.data.userId } : undefined;
