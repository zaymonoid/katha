/** Search box state and actions, shared by the combinator examples. */
import { Data, Effect } from "effect";

export type State = {
  readonly query: string;
  readonly results: readonly string[];
  readonly openPanels: readonly string[];
};

export type Action =
  | { readonly id: "search/run"; readonly data: string }
  | { readonly id: "search/succeeded"; readonly data: readonly string[] }
  | { readonly id: "search/failed"; readonly data: string }
  | { readonly id: "analytics/track"; readonly data: string }
  | { readonly id: "editor/change"; readonly data: string }
  | { readonly id: "panel/open"; readonly data: string };

export class SearchError extends Data.TaggedError("SearchError")<{ readonly message: string }> {}

export const fetchResults = (query: string): Effect.Effect<readonly string[], SearchError> =>
  Effect.succeed([`${query} one`, `${query} two`]);

export const save = (state: State): Effect.Effect<void> => Effect.log("saved", state.query);
