import { combinators } from "@zaymonoid/katha";
import { Effect } from "effect";
import { placeOrder } from "./fakes";

export type State = { readonly status: "open" | "placing" | "placed" | "failed" };
export type Action =
  | { readonly id: "order/place"; readonly data: { readonly basketId: string } }
  | { readonly id: "order/placed" }
  | { readonly id: "order/failed"; readonly data: string };

const { takeLeading } = combinators<State, Action>();

export const orders = takeLeading(["order/place"], (action, ctx) =>
  placeOrder(action.data.basketId).pipe(
    Effect.flatMap(() => ctx.dispatch({ id: "order/placed" })),
    Effect.catch((error) => ctx.dispatch({ id: "order/failed", data: error.message })),
  ),
);
