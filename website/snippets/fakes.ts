/** Stand-ins for server calls in the combinator examples. */
import { Data, Effect } from "effect";

export class RequestError extends Data.TaggedError("RequestError")<{ readonly message: string }> {}

export type Photo = { readonly id: string; readonly file: Blob };
export type Route = { readonly to: string; readonly minutes: number };

/** Upload one photo. Fails with a RequestError. */
export const uploadPhoto = (_photo: Photo): Effect.Effect<void, RequestError> => Effect.void;

/** Plan a train journey. Fails with a RequestError. */
export const planRoute = (to: string): Effect.Effect<Route, RequestError> =>
  Effect.succeed({ to, minutes: 42 });

/** Charge the card and place the order. Fails with a RequestError. */
export const placeOrder = (_basketId: string): Effect.Effect<void, RequestError> => Effect.void;

/** Save the text of a draft. Fails with a RequestError. */
export const saveDraft = (_text: string): Effect.Effect<void, RequestError> => Effect.void;

/** Delete a file on the server. Fails with a RequestError. */
export const deleteFile = (_path: string): Effect.Effect<void, RequestError> => Effect.void;
