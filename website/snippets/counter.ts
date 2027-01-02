/** A counter with a list of items, shared by the store, React and Lit examples. */
import { createStoreRef, type Process, type Reducer } from "@zaymonoid/katha";
import { Effect } from "effect";

export type State = {
  readonly count: number;
  readonly items: readonly { readonly id: string; readonly active: boolean }[];
};
export type Action = { readonly id: "counter/increment" };

export const reduce: Reducer<State, Action> = (state, action) =>
  action.id === "counter/increment" ? { ...state, count: state.count + 1 } : undefined;

export const rootProcess: Process<State, Action> = () => Effect.void;

export const { ref: store, attach } = createStoreRef<State, Action>({ count: 0, items: [] });
