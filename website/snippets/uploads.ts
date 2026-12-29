import { combinators } from "@zaymonoid/katha";
import { Effect } from "effect";
import { type Photo, uploadPhoto } from "./fakes";

export type State = { readonly uploaded: readonly string[]; readonly failed: readonly string[] };
export type Action =
  | { readonly id: "photo/add"; readonly data: Photo }
  | { readonly id: "photo/uploaded"; readonly data: string }
  | { readonly id: "photo/failed"; readonly data: string };

const { takeEvery } = combinators<State, Action>();

export const uploads = takeEvery(["photo/add"], (action, ctx) =>
  uploadPhoto(action.data).pipe(
    Effect.flatMap(() => ctx.dispatch({ id: "photo/uploaded", data: action.data.id })),
    Effect.catch(() => ctx.dispatch({ id: "photo/failed", data: action.data.id })),
  ),
);
