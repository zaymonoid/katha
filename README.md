# katha

> **katha** (कथा) /kə.tʰɑː/ _n. Sanskrit_: a story; a narrative told in sequence, where each event arises from the last and shapes what follows.

State management for TypeScript, built on [Effect](https://effect.website). Reducers compute the state. Processes, which are long-running Effects, wait for actions and do the work that takes time: requests, timers, retries and cancellation. Components stay idiomatic React or Lit.

> ⚠️ **Pre-1.0 experimental release.** The API is unstable, and any minor version may contain breaking changes.

**[Documentation](https://katha.zaymonoid.com/docs)** · [Quick start](https://katha.zaymonoid.com/docs/quick-start) · [Tutorial](https://katha.zaymonoid.com/docs/tutorial)

## Example: search as you type

The search waits until the user stops typing, cancels a request that a newer query replaces, and retries a request that fails.

```ts
// search.ts
import type { ActionsOf, Reducer, StateOf } from "@zaymonoid/katha";
import { combinators, combineReducers } from "@zaymonoid/katha";
import { Effect } from "effect";

type Book = { id: string; title: string };
type SearchState = { status: "idle" | "searching" | "failed"; books: readonly Book[] };
type SearchAction =
  | { id: "search/change"; data: string }
  | { id: "search/found"; data: readonly Book[] }
  | { id: "search/failed" };

const searchReducer: Reducer<SearchState, SearchAction> = (state, action) => {
  switch (action.id) {
    case "search/change":
      return { ...state, status: "searching" };
    case "search/found":
      return { status: "idle", books: action.data };
    case "search/failed":
      return { ...state, status: "failed" };
    default:
      return undefined; // no change
  }
};

// Each feature has its own slice of the state.
export const reduce = combineReducers({ search: searchReducer });
export type State = StateOf<typeof reduce>;
export type Action = ActionsOf<typeof reduce>;
export const initialState: State = { search: { status: "idle", books: [] } };

const findBooks = (query: string) =>
  Effect.tryPromise(async (signal) => {
    const response = await fetch(`/api/books?q=${encodeURIComponent(query)}`, { signal });
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return (await response.json()) as readonly Book[];
  }).pipe(Effect.timeout("5 seconds"), Effect.retry({ times: 2 }));

const { takeLatest } = combinators<State, Action>();

export const search = takeLatest(["search/change"], (action, ctx) =>
  Effect.gen(function* () {
    yield* Effect.sleep("300 millis");
    const books = action.data === "" ? [] : yield* findBooks(action.data);
    yield* ctx.put({ id: "search/found", data: books });
  }).pipe(Effect.catch(() => ctx.put({ id: "search/failed" }))),
);
```

[`takeLatest`](https://katha.zaymonoid.com/docs/concepts/take-latest) runs one handler at a time. Each `search/change` interrupts the handler that is still running, whether that handler is waiting, fetching or retrying. An interrupted `fetch` is aborted through its `signal`, so an old response cannot replace a newer one.

Components read plain values and call `dispatch`. No Effect types reach them:

```tsx
// BookSearch.tsx
import { useSelector } from "@zaymonoid/katha/react";
import { store } from "./store.ts";

export function BookSearch() {
  const { status, books } = useSelector(store, (state) => state.search);

  return (
    <section>
      <input
        type="search"
        aria-label="Search books"
        onChange={(event) => store.dispatch({ id: "search/change", data: event.target.value })}
      />
      {status === "searching" && <p>Searching</p>}
      {status === "failed" && <p role="alert">The search failed</p>}
      <ul>
        {books.map((book) => (
          <li key={book.id}>{book.title}</li>
        ))}
      </ul>
    </section>
  );
}
```

The store is created once for the whole application:

```ts
// store.ts
import { createStoreRef, makeStore, type Store } from "@zaymonoid/katha";
import { Context, Layer, ManagedRuntime } from "effect";
import { type Action, initialState, reduce, type State, search } from "./search.ts";

class AppStore extends Context.Service<AppStore, Store<State, Action>>()("AppStore") {}

const AppStoreLive = Layer.effect(AppStore, makeStore({ initialState, reduce, process: search }));

// Components can import the ref before the store has started.
export const { ref: store, attach } = createStoreRef<State, Action>(initialState);

ManagedRuntime.make(AppStoreLive)
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
```

For a process that the user pauses, steps and speeds up while it runs, see the Game of Life in the [quick start](https://katha.zaymonoid.com/docs/quick-start).

## Features compose

katha unbraids view, state and process. Components render the state and dispatch actions, reducers decide the next state, and processes orchestrate what happens over time. A new feature is a new slice and a new process beside the existing ones. The [tutorial](https://katha.zaymonoid.com/docs/tutorial) builds toast notifications this way, one requirement at a time. [Structuring an app](https://katha.zaymonoid.com/docs/guides/structuring-an-app) shows the folders and modules of a larger application.

## What you get

- **[Combinators](https://katha.zaymonoid.com/docs/concepts/combinators)**: `takeEvery`, `takeLatest`, `takeLeading` and `debounce` decide what happens when actions overlap.
- **UI integrations** for [React](https://katha.zaymonoid.com/docs/ui/react) and [Lit](https://katha.zaymonoid.com/docs/ui/lit). To connect another UI library, [write your own](https://katha.zaymonoid.com/docs/ui/write-your-own): the docs have Vue, Solid and Svelte versions to copy.
- **[`katha/query`](https://katha.zaymonoid.com/docs/query)**: cached server data, [mutations](https://katha.zaymonoid.com/docs/query/mutations), and [optimistic updates](https://katha.zaymonoid.com/docs/query/optimistic-updates) without rollback code.
- **[Devtools](https://katha.zaymonoid.com/docs/devtools)**: a debugger with time travel that shows which action caused which, and a query inspector for the cache.
- **[Testing](https://katha.zaymonoid.com/docs/guides/testing)**: run the real store with a fake server and a test clock, without a browser.
- **[Effect services](https://katha.zaymonoid.com/docs/guides/services)**: a process can require a service, and TypeScript reports an error if you do not provide it.

## Install

```bash
# npm
npm install @zaymonoid/katha effect@^4

# JSR, with Deno
deno add jsr:@zaymonoid/katha npm:effect@^4
```

katha requires Effect 4. The React integration also needs `react` and `use-sync-external-store`, and the Lit integration and the devtools need `lit`. See [Installation](https://katha.zaymonoid.com/docs/installation) for every entry point.

## Contributing

To ask for a UI integration or report a problem, [open an issue](https://github.com/zaymonoid/katha/issues). Changes between versions are in the [changelog](https://github.com/zaymonoid/katha/blob/main/CHANGELOG.md).

## License

[MIT](https://github.com/zaymonoid/katha/blob/main/LICENSE)
