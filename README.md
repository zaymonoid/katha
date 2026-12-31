# katha

> **katha** (कथा) /kə.tʰɑː/ _n. Sanskrit_ — a story; a narrative told in sequence, where each event arises from the last and shapes what follows.

Saga-pattern state management built on [Effect-TS](https://effect.website) structured concurrency — a minimal store plus long-running processes that coordinate side effects with typed cancellation, scoped lifetimes, and fiber-based coordination.

> ⚠️ **Pre-1.0 experimental release.** The API is unstable and may change between versions. Expect breaking changes without notice.

---

## In the Beginning

As Effect grows in popularity, developers need a way to manage application state that leverages the runtime they're already using — without being locked to a specific UI framework.

Redux-saga showed that long-running processes coordinating side effects via actions is a powerful model. katha brings that model to Effect-TS, where the runtime already provides everything sagas need.

katha connects a minimal store (reducer + action stream) with the familiar saga combinators (`takeEvery`, `takeLatest`, `takeLeading`, `debounce`). Because processes are plain Effects, all the async machinery — retries, timeouts, scheduling, resource management, dependency injection — comes from the Effect ecosystem natively. No reinventing the wheel.

**Leverage the power of Effect for state, and let UI libraries do the thing they're actually good at.** [Bridge katha](#integration) natively into your reactive UI library of choice — React via hooks, Lit via reactive controllers. First class developer experience on both sides of the fold.

---

## Install

```bash
# npm
npm install @zaymonoid/katha effect@^4

# deno
deno add jsr:@zaymonoid/katha npm:effect@^4
```

katha is compatible with [Effect 4](https://github.com/Effect-TS/effect).

---

## Quick start

[Conway's Game of Life](https://en.wikipedia.org/wiki/Conway%27s_Game_of_Life), which a user can play, pause, step, draw on and speed up while the game runs.

`life.ts`, the store:

```ts
import { combinators, combineReducers, createStoreRef, makeStore } from "@zaymonoid/katha";
import type { ActionsOf, Process, Reducer, StateOf, Store } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime, Schedule } from "effect";
import { type Board, type Cell, glider, nextBoard, setCell } from "./board.ts";

// --- State and actions -------------------------------------------------------

type LifeState = { board: Board; playing: boolean; stepMs: number };
type LifeAction =
  | { id: "life/toggle" }
  | { id: "life/step" }
  | { id: "life/setCell"; data: Cell }
  | { id: "life/setStepMs"; data: number };

const initialLifeState: LifeState = { board: glider, playing: false, stepMs: 50 };

// --- Reducer -----------------------------------------------------------------

const lifeReducer: Reducer<LifeState, LifeAction> = (state, action) => {
  switch (action.id) {
    case "life/toggle":
      return { ...state, playing: !state.playing };
    case "life/step":
      return { ...state, board: nextBoard(state.board) };
    case "life/setCell":
      return { ...state, board: setCell(state.board, action.data) };
    case "life/setStepMs":
      return { ...state, stepMs: action.data };
    default:
      return undefined; // no change
  }
};

// --- Slices ------------------------------------------------------------------

// Each feature has its own slice, so a new feature leaves the existing code as it is.
const reduce = combineReducers({ life: lifeReducer });

type State = StateOf<typeof reduce>;
type Action = ActionsOf<typeof reduce>;

const initialState: State = { life: initialLifeState };

// --- Processes ---------------------------------------------------------------

// Usually defined once per store and imported by each feature, so that every handler is typed.
export const { takeEvery, takeLatest, takeLeading, debounce } = combinators<State, Action>();

const ticker = takeLatest(["life/toggle", "life/setStepMs"], (_action, ctx, { life }) =>
  Effect.gen(function* () {
    if (!life.playing) return;
    yield* Effect.schedule(ctx.put({ id: "life/step" }), Schedule.spaced(life.stepMs));
  }),
);

const rootProcess: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* ticker(ctx);
    // start more processes here
  });

// --- Store -------------------------------------------------------------------

class AppStore extends Context.Service<AppStore, Store<State, Action>>()("AppStore") {}

const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

// --- Store ref ---------------------------------------------------------------

export const { ref: store, attach } = createStoreRef<State, Action>(initialState);

const runtime = ManagedRuntime.make(AppStoreLive);
runtime
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
```

`GameOfLife.tsx`, a React component that renders the store:

```tsx
import { useSelector } from "@zaymonoid/katha/react";
import { cellsOf } from "./board.ts";
import { store } from "./life.ts";

export function GameOfLife() {
  const board = useSelector(store, (state) => state.life.board);
  const playing = useSelector(store, (state) => state.life.playing);
  const stepMs = useSelector(store, (state) => state.life.stepMs);

  return (
    <section>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${board[0].length}, 1fr)`,
          maxWidth: "24rem",
        }}
      >
        {cellsOf(board).map(({ x, y, alive }) => (
          <button
            key={`${x},${y}`}
            type="button"
            aria-label={`Column ${x + 1}, row ${y + 1}`}
            aria-pressed={alive}
            style={{
              aspectRatio: 1,
              padding: 0,
              background: alive ? "currentColor" : "transparent",
            }}
            onClick={() => store.dispatch({ id: "life/setCell", data: { x, y, alive: !alive } })}
          />
        ))}
      </div>

      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => store.dispatch({ id: "life/toggle" })}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d={playing ? "M3 2h4v12H3zM9 2h4v12H9z" : "M4 2l10 6-10 6z"} />
        </svg>
      </button>
      <button type="button" onClick={() => store.dispatch({ id: "life/step" })}>
        Step
      </button>
      <label>
        Time per step{" "}
        <input
          type="range"
          min={10}
          max={500}
          step={10}
          value={stepMs}
          onChange={(event) =>
            store.dispatch({ id: "life/setStepMs", data: event.target.valueAsNumber })
          }
        />{" "}
        <output>{stepMs} ms</output>
      </label>
    </section>
  );
}
```

<details>
<summary><code>board.ts</code>, the rules as pure functions</summary>

```ts
export type Board = readonly string[];
export type Position = { readonly x: number; readonly y: number };
export type Cell = Position & { readonly alive: boolean };

const shape = ["·█·", "··█", "███"];

/** A glider, a shape that moves across the board, on 24 by 16 cells. */
export const glider: Board = Array.from({ length: 16 }, (_, y) => (shape[y] ?? "").padEnd(24, "·"));

export const cellsOf = (board: Board): readonly Cell[] =>
  board.flatMap((row, y) => [...row].map((cell, x) => ({ x, y, alive: cell === "█" })));

const mapCells = (board: Board, change: (alive: boolean, at: Position) => boolean): Board =>
  board.map((row, y) =>
    [...row].map((cell, x) => (change(cell === "█", { x, y }) ? "█" : "·")).join(""),
  );

const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ dx, dy })));

/** The edges of the board join, so a cell on the left edge has neighbours on the right edge. */
const countNeighbours = (board: Board, { x, y }: Position): number =>
  around.filter(({ dx, dy }) => {
    if (dx === 0 && dy === 0) return false;
    const row = board[(y + dy + board.length) % board.length];
    return row[(x + dx + row.length) % row.length] === "█";
  }).length;

/** Three neighbours bring a cell to life. A living cell stays alive with two or three. */
export const nextBoard = (board: Board): Board =>
  mapCells(board, (alive, at) => {
    const count = countNeighbours(board, at);
    return count === 3 || (alive && count === 2);
  });

export const setCell = (board: Board, cell: Cell): Board =>
  mapCells(board, (alive, at) => (at.x === cell.x && at.y === cell.y ? cell.alive : alive));
```

</details>

Use the ref anywhere — actions buffer until the store boots and attaches:

```ts
store.subscribe(({ life }) => console.log(life.board.join("\n")));

store.dispatch({ id: "life/toggle" });
store.dispatch({ id: "life/setStepMs", data: 200 });
```

`ticker` repeats `life/step` on a schedule. When `life/toggle` or `life/setStepMs` arrives, `takeLatest` interrupts that schedule and runs the handler again with the new state, so there is no timer to clear and never a second schedule. Drawing a cell needs no coordination: the store reduces one action at a time, and the next step includes the new cell.

---

## Core concepts

### Store

`makeStore` returns an Effect that creates a store scoped to the runtime. The store has two faces:

**Processes** receive a `StoreContext` — the Effect-side API for reading state and sending actions:

```ts
ctx.put(action); // Effect<void> — reduce and publish
ctx.select(); // Effect<S> — read current state
ctx.state; // SubscriptionRef<S> — stream it with SubscriptionRef.changes(ctx.state)
ctx.transitions; // PubSub<{ action, state }> — every action, with the state its reduction produced
```

**Consuming code** interacts with a `StoreHandle` — a plain JS interface with no Effect types. You get one from `createStoreRef`:

```ts
store.dispatch(action); // void — dispatch an action
store.getState(); // S — read current state
store.subscribe(fn); // () => void — subscribe to state changes
```

A process puts, and everything else dispatches. `yield* ctx.put(action)` finishes after the reducer has run; `store.dispatch(action)` adds the action to a queue and returns immediately.

For rendering, prefer the [UI integrations](#integration) (`fromStore` for Lit, `useSelector` for React) — they add deep equality checks and framework-native reactivity on top of the raw `StoreHandle`.

### `createStoreRef`

Effect boots asynchronously, but your app needs a store reference at import time. `createStoreRef` bridges this gap — it returns a `StoreHandle` you can use immediately, buffering actions and subscriptions until the real store is attached and ready:

```ts
import { createStoreRef } from "@zaymonoid/katha";
import { ManagedRuntime } from "effect";

const { ref, attach } = createStoreRef<State, Action>(initialState);

// Use ref immediately (actions buffer until attach)
ref.dispatch({ id: "early-action" });
ref.subscribe((s) => render(s));

// Later, when the Effect runtime is ready (AppStore is your store's service):
const runtime = ManagedRuntime.make(AppStoreLive);
runtime.runPromise(AppStore).then(attach); // replays subscribers, flushes buffered actions
```

### Reducers

Reducers are pure functions that take the current state and an action and return the next state. Actions describe _what happened_; the reducer decides _what it means_. Let's build a simple toast notification system:

```ts
import type { Reducer } from "@zaymonoid/katha";

type Toast = { id: number; message: string; durationMs: number };

type ToastAction =
  { id: "toast/show"; data: Omit<Toast, "id"> } | { id: "toast/clear"; data: { id: number } };

interface ToastState {
  readonly lastId: number;
  readonly toasts: readonly Toast[];
}

const initialToastState: ToastState = { lastId: 0, toasts: [] };

const toastReducer: Reducer<ToastState, ToastAction> = (state, action) => {
  switch (action.id) {
    case "toast/show": {
      const id = state.lastId + 1;
      return { lastId: id, toasts: [...state.toasts, { ...action.data, id }] };
    }
    case "toast/clear":
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.data.id) };
    default:
      return undefined; // no change
  }
};
```

The reducer numbers each toast from `lastId`, a counter in the state, so the same state and action always produce the same id. A value that comes from neither, such as the current time, would make the reducer impure. Compute such a value before you dispatch, and put it in the action:

```ts
type MessageAction = { id: "message/send"; data: { text: string; sentAt: number } };

const makeMessage = (text: string, sentAt: number): MessageAction => ({
  id: "message/send",
  data: { text, sentAt },
});

// at the call site
store.dispatch(makeMessage("Hello", Date.now()));
```

This keeps reducers trivially testable — the same input always produces the same output.

Returning `undefined` means "this action isn't mine" — the previous state reference is preserved. `combineReducers` uses this to skip allocating a new object when no slice actually changed, keeping referential equality intact and avoiding unnecessary re-renders:

```ts
import { combineReducers } from "@zaymonoid/katha";
import type { StateOf, ActionsOf } from "@zaymonoid/katha";

const rootReducer = combineReducers({
  toasts: toastReducer,
  users: usersReducer,
  posts: postsReducer,
});

type AppState = StateOf<typeof rootReducer>; // { toasts: ToastState; users: ...; posts: ... }
type AppAction = ActionsOf<typeof rootReducer>; // ToastAction | UsersAction | PostsAction
```

`StateOf` and `ActionsOf` extract the combined types from the reducer so you never write them by hand — define your slices, combine them, and the root types follow.

### Processes

The toast reducer can show and clear toasts — but what if we want them to auto-dismiss after a timeout? That's async coordination, and it's what processes are for.

A process is a long-running Effect that reacts to actions and state changes. It runs for the lifetime of the store and is automatically cleaned up when the store scope closes. Here's the other half of our toast system:

```ts
const autoDismiss = takeEvery(["toast/show"], (action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(action.data.durationMs);
    yield* ctx.put({ id: "toast/clear", data: { id: state.toasts.lastId } });
  }),
);
```

`takeEvery` forks a new fiber for each `toast/show` action, so multiple toasts dismiss independently on their own timers. The handler's `state` parameter is the state right after its own action, so `state.toasts.lastId` is the id of the toast that action added. `ctx.select()` returns the state now, and after the sleep that may include newer toasts. The process uses `ctx.put` to send a `toast/clear` action back through the reducer — processes and reducers coordinate through the same action stream.

Each process receives a `StoreContext`:

| Member            | Type                       | Purpose                                                         |
| ----------------- | -------------------------- | --------------------------------------------------------------- |
| `ctx.put`         | `(A) => Effect<void>`      | Reduce action into state, then publish its transition           |
| `ctx.select`      | `() => Effect<S>`          | Read the current state snapshot                                 |
| `ctx.state`       | `SubscriptionRef<S>`       | Reactive state (`SubscriptionRef.changes`)                      |
| `ctx.transitions` | `PubSub<Transition<S, A>>` | Event stream: each action with the state its reduction produced |

`ctx.transitions` is the store's single event stream — every action is published to it once, in reducer order, paired with the state that action's own reduction produced. The combinators subscribe to it; to listen by hand, subscribe and take `.action`:

```ts
const sub = yield* PubSub.subscribe(ctx.transitions);
const { action, state } = yield* PubSub.take(sub);
```

Subscribe before awaiting anything async in a process, or early actions may be missed.

> **Migrating from 0.3:** `ctx.actions` / `store.actions` (`PubSub<A>`) is replaced by `ctx.transitions`. `PubSub.subscribe(ctx.actions)` becomes `PubSub.subscribe(ctx.transitions)`, reading `.action` from each value.

Processes compose by yielding sub-processes. Each `yield*` sets up listeners and returns immediately, so multiple sub-processes run concurrently as fibers:

```ts
const rootProcess: Process<AppState, AppAction> = (ctx) =>
  Effect.gen(function* () {
    yield* autoDismiss(ctx);
    yield* otherAppProcessA(ctx);
    yield* otherAppProcessB(ctx);
  });
```

Because processes are plain Effects, the entire Effect ecosystem works natively — retries, timeouts, resource management, dependency injection — without any katha-specific wrapper API.

A handler's requirements become requirements of the process the combinator returns, and so of the store — provide them where you build it.

### Combinators

Saga-style concurrency strategies for handling actions. Each returns a `Process` you can compose into your root process — except `take`, an Effect you `yield*` inside a process to wait for the next matching action. `take` is a standalone export; `combinators()` binds the other four.

| Combinator                         | Behavior                                            |
| ---------------------------------- | --------------------------------------------------- |
| `takeEvery(ids, handler)`          | Fork a handler for every match. No cancellation.    |
| `takeLatest(ids, handler)`         | Cancel the previous handler, fork a new one.        |
| `takeLeading(ids, handler)`        | Ignore new triggers while a handler is running.     |
| `debounce(duration, ids, handler)` | Wait for a quiet period, then run once.             |
| `take(ctx, ids)`                   | Suspend until a matching action arrives (one-shot). |

A handler is called as `handler(action, ctx, state)`: the narrowed action, the store context, and the state that action's own reduction produced. Read `state` rather than `ctx.select()` when the handler needs state as of its trigger — by the time a forked handler runs, the store may already reflect later actions. (For `debounce`, `state` is as of the last action in the burst.)

Each combinator subscribes to the transition stream and forks a long-lived listener fiber. Calling `yield* search(ctx)` sets up the listener and **returns immediately** — it doesn't block. So yielding multiple combinators in sequence starts concurrent listeners, not a sequential chain. Processes compose the same way: a sub-process yields to its combinators, and the root process yields to sub-processes.

```ts
import { combinators } from "@zaymonoid/katha";
import type { Process } from "@zaymonoid/katha";

// Bind your state/action types once — all combinators are fully typed from here
const { takeLatest, takeEvery, debounce } = combinators<State, Action>();

// Define handlers as standalone values
const search = takeLatest(["search/run"], (action, ctx) =>
  Effect.gen(function* () {
    const results = yield* fetchResults(action.data);
    yield* ctx.put({ id: "search/succeeded", data: results });
  }),
);

const track = takeEvery(["analytics/track"], (action, ctx) =>
  Effect.log(`tracked: ${action.data}`),
);

const autoSave = debounce("500 millis", ["editor/change"], (action, ctx) =>
  Effect.gen(function* () {
    const state = yield* ctx.select();
    yield* save(state);
  }),
);

// Handlers also get the state their trigger's own reduction produced —
// `ctx.select()` may already reflect later actions
const trackOpen = takeEvery(["panel/open"], (action, ctx, state) =>
  Effect.log(`opened ${action.data} with ${state.openPanels.length} panels open`),
);

// Each yield* starts a listener and returns immediately — all run concurrently
const root: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* search(ctx);
    yield* track(ctx);
    yield* autoSave(ctx);
    yield* trackOpen(ctx);
  });
```

> **Best practice:** Call `combinators<State, Action>()` once and export the bound functions from a shared module. This keeps your type parameters in one place and gives every process file a consistent, fully-typed import.
>
> ```ts
> // combinators.ts
> import { combinators } from "@zaymonoid/katha";
> import type { State, Action } from "./store.ts";
>
> export const { takeEvery, takeLatest, takeLeading, debounce } =
>   combinators<State, Action>();
> ```

### Value equality

Unnecessary re-renders are avoided at two levels:

1. **Reducers** — returning `undefined` means "no change", preserving the previous state reference. `combineReducers` only allocates a new object when at least one slice actually changed.
2. **Selectors** — consumer bindings like `fromStore` use deep equality (`fast-equals`) to compare selected values. Even if the state reference changes, subscribers only re-render when the selected slice is structurally different.

Together these mean you can freely select derived data (filtered lists, computed objects) without worrying about spurious updates.

---

## Integration

### Lit

Reactive controller for [Lit](https://lit.dev) components. Selectors are compared with deep equality — derived objects and filtered arrays won't cause re-renders unless the values actually change. `value` is derived on every read, so a selector may read the host's properties (`(s) => s.users[this.userId]`) and stays current in `willUpdate` as well as `render`.

```ts
import { fromStore } from "@zaymonoid/katha/lit";
import { html, LitElement } from "lit";

class MyComponent extends LitElement {
  private count = fromStore(this, store, (s) => s.count);
  private active = fromStore(this, store, (s) => s.items.filter((i) => i.active));

  render() {
    return html`
      <p>Count: ${this.count.value}, Active: ${this.active.value.length}</p>
      <button @click=${() => store.dispatch({ id: "counter/increment" })}>+1</button>
    `;
  }
}
```

### React

Hook for [React](https://react.dev) 18+. Selectors are compared with deep equality — derived objects and filtered arrays only trigger a re-render when the selected value is structurally different.

Requires [`use-sync-external-store`](https://www.npmjs.com/package/use-sync-external-store) alongside `react`:

```bash
npm install react use-sync-external-store
```

```tsx
import { useSelector } from "@zaymonoid/katha/react";

function MyComponent() {
  const count = useSelector(store, (s) => s.count);
  const active = useSelector(store, (s) => s.items.filter((i) => i.active));

  return (
    <div>
      <p>
        Count: {count}, Active: {active.length}
      </p>
      <button onClick={() => store.dispatch({ id: "counter/increment" })}>+1</button>
    </div>
  );
}
```

For [mutations](#mutations), `useMutation` bundles the lifecycle read with a stable trigger. Mutation state is store-backed, so every component using the same mutation sees the same lifecycle:

```tsx
import { useMutation } from "@zaymonoid/katha/react";

function SaveButton() {
  const { isPending, error, trigger } = useMutation(store, updateUser);
  return (
    <>
      <button disabled={isPending} onClick={() => trigger({ id: "u1", name: "Ada" })}>
        Save
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
```

Your UI library of choice isn't listed? [Open an issue](https://github.com/zaymonoid/katha/issues) or file a PR — integrations are thin adapters and relatively straightforward to add.

---

## katha/query

Data fetching with caching and stale-while-revalidate, inspired by [SWR](https://swr.vercel.app) and [TanStack Query](https://tanstack.com/query). Available as a separate import. The query system is itself just a reducer + process — the same primitives available to user-land code.

### How it works

A query is defined by a `derive` function that runs on every state change. `derive` inspects the current state and returns what should be fetched: a `{ key, fetch }` entry, an array of entries, or `null` (nothing needed right now).

Each entry is cached at `state.queries.cache[name][key]` — nested by query name, then key, so no character is reserved in either. Read it through the query's selectors rather than directly: they fold in [optimistic overlays](#mutations).

The query process reconciles derived entries against what's already cached or in-flight. An entry is _fresh_ when it exists and is not marked stale:

| Entry  | In-flight | Action                                                       |
| ------ | --------- | ------------------------------------------------------------ |
| fresh  | no        | Skip — serve cached data                                     |
| fresh  | yes       | Leave alone — serve stale data while refetch completes (SWR) |
| stale  | no        | Fork a background refetch — data stays visible               |
| stale  | yes       | Interrupt (the response predates the invalidation), refork   |
| absent | no        | Fork a new fetch                                             |
| absent | yes       | Interrupt and refetch (hard-invalidated mid-flight)          |

Invalidation comes in two flavours, both built by the definition's own `makeInvalidateAction` — a plain action constructor, sent with `store.dispatch`, or `ctx.put` in a process. A **hard** invalidate (`store.dispatch(userQuery.makeInvalidateAction())`) deletes matching entries — the next reconciliation refetches from a loading state. A **soft** invalidate (`userQuery.makeInvalidateAction({ soft: true })`) marks entries stale instead: cached data stays visible while the refetch happens in the background, so nothing flashes. Pass `key` to invalidate the single `cache[name][key]` entry instead of every key of the query. From a process, `yield* ctx.put(userQuery.makeInvalidateAction({ soft: true }))`. [Mutations](#mutations) use soft, keyed invalidation automatically. Built-in TTL support is coming soon.

### Defining queries

`defineQuery` supports two modes based on what the derive function returns:

- **Single query** — return a `{ key, fetch }` object (or `null` to skip). Read with `query.select(state)`.
- **Multi query** — return an array of `{ key, fetch }` entries. Each is independently cached and fetched. Read individual entries with `query.selectByKey(state, key)`.

```ts
import { defineQuery, queriesReducer, initialQueriesState } from "@zaymonoid/katha/query";

// Single: one user at a time
const userQuery = defineQuery<User, AppState>("user", (state) =>
  state.userId ? { key: state.userId, fetch: fetchUser(state.userId) } : null,
);

// Multi: many entries derived from state
const categoryTxQuery = defineQuery<Transaction[], AppState>("categoryTx", (state) =>
  state.expandedCategories.map((cat) => ({
    key: cat,
    fetch: fetchTransactions(cat),
  })),
);
```

### Wiring into your store

```ts
// Add the query reducer to your store
const reduce = combineReducers({
  queries: queriesReducer,
  // ...other slices
});

// The slice must be named `queries`; start it from initialQueriesState
const initialState: AppState = {
  queries: initialQueriesState,
  // ...other slices
};

// Register query processes alongside your other processes
const rootProcess: Process<AppState, AppAction> = (ctx) =>
  Effect.gen(function* () {
    yield* userQuery.process(ctx);
    yield* categoryTxQuery.process(ctx);
  });

// Read cached data from the UI
const cached = userQuery.select(store.getState());
```

### Using services

A fetch or a mutation's `run` can require services like any other Effect. Whatever they require becomes a requirement of the definition's `process`, then of the root process, then of the store — so you provide it once, where the store is built, and every query and mutation shares it. There is no `Effect.provide` on individual definitions.

```ts
class ApiClient extends Context.Service<
  ApiClient,
  {
    readonly fetchUser: (id: string) => Effect.Effect<User, ApiError>;
    readonly updateUser: (vars: { id: string; name: string }) => Effect.Effect<void, ApiError>;
  }
>()("ApiClient") {}

// Annotate `state` and let the rest infer: userQuery.process requires ApiClient
const userQuery = defineQuery("user", ({ userId }: AppState) => ({
  key: userId,
  fetch: Effect.gen(function* () {
    const api = yield* ApiClient;
    return yield* api.fetchUser(userId);
  }),
}));

const updateUser = defineMutation("updateUser", {
  query: userQuery,
  run: (vars: { id: string; name: string }) =>
    Effect.gen(function* () {
      const api = yield* ApiClient;
      yield* api.updateUser(vars);
    }),
});

// ApiClient is written out here to show where it ends up. It's often better to leave
// it inferred: type `ctx` as StoreContext<AppState, AppAction> and drop the annotation.
const rootProcess: Process<AppState, AppAction, ApiClient> = (ctx) =>
  Effect.gen(function* () {
    yield* userQuery.process(ctx);
    yield* updateUser.process(ctx);
  });

class AppStore extends Context.Service<AppStore, Store<AppState, AppAction>>()("AppStore") {}

// The store's layer requires ApiClient, because rootProcess does
const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

// Provide it once. Leaving this out is a type error, not a runtime surprise.
const runtime = ManagedRuntime.make(AppStoreLive.pipe(Layer.provide(ApiClientLive)));
```

Testing against a fake is the same wiring with a different layer:

```ts
const FakeApi = Layer.succeed(ApiClient, {
  fetchUser: (id) => Effect.succeed({ id, name: "Ada" }),
  updateUser: () => Effect.fail(new ApiError()), // exercise the rollback path
});

const runtime = ManagedRuntime.make(AppStoreLive.pipe(Layer.provide(FakeApi)));
```

A few details:

- **Explicit `<T, S>` means no requirements.** TypeScript infers all type arguments or none, so `defineQuery<User, AppState>(…)` leaves the requirements at `never` and a fetch that needs a service is a type error. Annotate the `derive` parameter instead, as above — or, to stay explicit, pass the entry type as well: `defineQuery<User, AppState, QueryEntry<User, ApiClient>>(…)`.
- **Entries can differ.** If `derive` returns entries whose fetches need different services — across branches or within an array — the query requires the union.
- **A mutation's requirements are its own.** They come from `run` alone; the target query's fetch is never run by the mutation.
- **`Scope` is handled for you.** Each fetch and each mutation run gets its own scope, closed when it ends. A fetch can use `Effect.acquireRelease` without wrapping itself in `Effect.scoped`, and the resource is released with the fetch rather than held until the store closes. Releasing is part of ending: when a fetch is interrupted (its entry was invalidated mid-flight), the query waits for the fetch's finalizers before starting the next one, so keep them quick.

### Mutations

Mutations are the write side of the data layer. `defineMutation` builds one from the same primitives as queries — the queries reducer plus a process — and the definition hands back everything a caller needs:

| Member                        | Purpose                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `updateUser.makeAction(vars)` | Build the trigger action for one run (plain data). Send it with `store.dispatch`, or `ctx.put` in a process. |
| `updateUser.select(state)`    | Lifecycle of the latest run: `{ status: "idle" }` \| pending \| success \| error.                            |
| `updateUser.process(ctx)`     | The process that runs it. Register it next to your query processes.                                          |

Mutation state lives in the same `queries` slice and the trigger is a queries action (`katha/query/mutation/run`, carrying the mutation name), so there is no new reducer or action type to add.

#### Defining a mutation

The definition takes its target query, so data, state, and variables types all infer from siblings — no explicit type arguments:

```ts
import { defineMutation } from "@zaymonoid/katha/query";

const updateUser = defineMutation("updateUser", {
  query: userQuery, // the target query — T and S infer from here
  run: (vars: { id: string; name: string }) => api.updateUser(vars), // an Effect; V infers from here
  optimistic: (data, vars) => ({ ...data, name: vars.name }), // (User, V) => User, fully inferred
  invalidates: [invitationsQuery], // extras — the target query is always included
});

// Multi-key target: say which key the mutation touches
const addTransaction = defineMutation("addTransaction", {
  query: categoryTxQuery,
  key: (vars) => vars.category, // only cache.categoryTx[category] is overlaid and invalidated
  run: (vars: { category: string; tx: Transaction }) => api.addTransaction(vars),
  optimistic: (data, vars) => [...data, vars.tx],
});
```

| Option        | Purpose                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `query`       | The query the mutation writes to. Overlaid while the run is pending, soft-invalidated when it ends (on error only if overlaid). |
| `key`         | Multi-key targets only: which entry (`cache[name][key]`) a run touches, resolved from its variables.                            |
| `run`         | The mutation effect. Its success value is unused; failures and defects alike become `katha/query/mutation/error`.               |
| `optimistic`  | `(data, variables) => data`, folded over the target's cached data while the run is in flight.                                   |
| `invalidates` | Extra queries to soft-invalidate (every key) on success. The target query is always included.                                   |
| `concurrency` | `"every"` (default) runs every trigger concurrently; `"leading"` ignores triggers while one is in flight.                       |

Register the process alongside the query processes and the mutation is live:

```ts
const rootProcess: Process<AppState, AppAction> = (ctx) =>
  Effect.gen(function* () {
    yield* userQuery.process(ctx);
    yield* updateUser.process(ctx);
  });
```

**Optimism lives on the read path.** The canonical cache is never optimistically written. Dispatching `updateUser.makeAction(vars)` records a pending _intent_ — plain data in `state.queries.overlays` — and the target query's own `select`/`selectByKey` fold pending intents over cached data. Every consumer sees the optimistic view without importing anything mutation-related, and rollback is a non-event: on error the intent is removed, and the next select derives the pre-mutation view. No snapshots, no compensating actions, and interleaved mutations stay correct by construction — each surviving intent simply re-derives over the canonical data.

**Success always reconciles with the server.** The optimistic function only has to be approximately right for the pending window: on success the mutation soft-invalidates its target queries and the overlay is held ("settling") until the refetched data lands. Both happen in the single `katha/query/mutation/success` transition, and the reducer releases the overlay in the same action that writes the fresh data, so the optimistic view hands off to server truth with no flash at either edge. A response that was already in flight when the mutation succeeded never releases the overlay — the reconciler refetches and that data settles it. If the refetch itself fails, the overlay is released and the last data the cache trusted shows with the entry's error. That data was read before the mutation, so the change disappears from view until you re-invalidate to retry.

**Responses are discarded while an intent is open.** A fetch can't tell whether it read the server before or after the mutation's write. A background refetch in flight when the mutation starts, or one started while it runs, may already include the change, and folding the overlay over it would count the write twice. So while an intent is open on an entry, responses for that entry are not trusted. An intent is open while its mutation is pending, and while it is settling for a response that predates its success invalidation. Such a response is discarded: its data is not written, a failure is not recorded, and nothing settles. The fetch simply ends. Every way an intent can exit soft-invalidates its targets, on success and on `katha/query/mutation/error` alike, so the reconciler fetches truth once the window closes, and that response lands normally.

The same rule covers an entry with no data yet: a first load, or a reload after a hard invalidate, that lands while an intent is open is discarded too. The entry stays loading until the mutation finishes, and then loads.

The costs are deliberate. A failed mutation triggers one extra refetch of its targets. Changes made by others don't show on an entry until the mutations open on it have finished.

Overlays are keyed to the entry they were issued for. A single-key query whose key comes from state (say, the selected user) keeps its overlay on the key it derived when the mutation was dispatched, so switching selection mid-flight neither shows the optimistic value on the new key nor lets the new key's fetch settle the old key's overlay.

**Concurrency** defaults to `takeEvery` — the overlay model keeps interleaved runs correct, so concurrency is safe. Pass `concurrency: "leading"` for double-submit protection. There is deliberately no `"latest"`: interrupting an in-flight HTTP mutation doesn't un-send it.

A mutation that overlays several queries at once can pass a list of targets (built with `onQuery` / `onQueryKey`) instead of a single `query`:

```ts
import { onQuery, onQueryKey } from "@zaymonoid/katha/query";

// With no `query` to infer from, pass the name, variables and app state types
const complexMutation = defineMutation<"complexMutation", Vars, AppState>("complexMutation", {
  run: (vars) => api.complex(vars),
  optimistic: [
    onQuery(userQuery, (data, vars) => ({ ...data, name: vars.name })),
    onQueryKey(
      categoryTxQuery,
      (vars) => vars.category,
      (data, vars) => [...data, vars.tx],
    ),
  ],
});
```

#### Triggering a mutation from a component

`updateUser.makeAction(variables)` is the mutation's action constructor — plain data, no side effects. It returns the `katha/query/mutation/run` action for this mutation, typed by its variables, so no id string appears at the call site. Dispatch it through your app's `StoreHandle` (the `ref` from [`createStoreRef`](#createstoreref), or `makeStore(...).handle`) and read the lifecycle back with `updateUser.select`:

```ts
import { store } from "./store.ts"; // your app's StoreHandle
import { updateUser } from "./mutations.ts";

store.dispatch(updateUser.makeAction({ id: "u1", name: "Ada" }));

const save = updateUser.select(store.getState()); // { status: "idle" } | pending | success | error
if (save.status === "error") console.warn(save.error, save.variables);
```

In a Lit component, `fromStore` keeps the lifecycle reactive:

```ts
import { fromStore } from "@zaymonoid/katha/lit";
import { html, LitElement, nothing } from "lit";
import { store } from "./store.ts";
import { updateUser } from "./mutations.ts";

class SaveButton extends LitElement {
  private save = fromStore(this, store, updateUser.select);

  render() {
    const save = this.save.value;
    return html`
      <button
        ?disabled=${save.status === "pending"}
        @click=${() => store.dispatch(updateUser.makeAction({ id: "u1", name: "Ada" }))}
      >
        Save
      </button>
      ${save.status === "error" ? html`<p role="alert">${save.error}</p>` : nothing}
    `;
  }
}
```

In React, `useMutation` bundles the lifecycle read with a stable `trigger` that dispatches `makeAction` for you:

```tsx
import { useMutation } from "@zaymonoid/katha/react";

function SaveButton() {
  const { isPending, error, trigger } = useMutation(store, updateUser);
  return (
    <button disabled={isPending} onClick={() => trigger({ id: "u1", name: "Ada" })}>
      Save
    </button>
  );
}
```

See the [React integration](#react) for the full hook.

#### Triggering a mutation from a process

The same constructor works from a process — send it with `ctx.put`. A process can turn an app action into a mutation run, and because every id the data layer uses is namespaced under `katha/` and exported as `QueryActionId` / `MutationActionId`, it can also react to the outcome. The lifecycle ids (`katha/query/mutation/started`, then `katha/query/mutation/success` — which carries the soft invalidations — or `katha/query/mutation/error`, then the refetch) are shared by every mutation, so match on `data.name` to pick out one:

```ts
import { MutationActionId } from "@zaymonoid/katha/query";

const { takeEvery } = combinators<AppState, AppAction>();

// An app action becomes a mutation run
const submitProfile = takeEvery(["profile/submit"], (action, ctx) =>
  ctx.put(updateUser.makeAction({ id: action.data.id, name: action.data.name })),
);

// React to this mutation's outcome
const notifySaved = takeEvery([MutationActionId.success], (action, ctx) =>
  action.data.name === updateUser.name
    ? ctx.put({ id: "toast/show", data: { message: "Saved!", durationMs: 3000 } })
    : Effect.void,
);
```

The whole lifecycle is visible in the action history, and none of the `katha/` ids can collide with your own.

### Query inspector

A devtool for the query cache: see [Devtools](#devtools).

## Devtools

The devtools shell (`@zaymonoid/katha/devtools-shell`) hosts katha's devtools, each a tab: a trigger button and a docked, resizable set of tabs. Alt+Shift+D toggles it; open state, tab, height and edge persist in `localStorage`.

```ts
import { makeDebugger } from "@zaymonoid/katha/debugger";
import { mountDevtool } from "@zaymonoid/katha/devtools-shell";
import { makeQueryInspector } from "@zaymonoid/katha/query-inspector";

const appDebugger = makeDebugger();
const store = yield* makeStore(appDebugger.instrument({ initialState, reduce, process }));
// or build the store's layer under appDebugger.layer

mountDevtool(appDebugger);
mountDevtool(makeQueryInspector({ store: store.handle }));
```

- **The debugger** debugs a whole katha instance: its store, processes and actions. Time travel, state diffs, causality, handler runs, session export and import, and a dispatch box into the store. Instrumenting needs no UI library: the debugger's view loads the first time its tab opens.
- **The query inspector** lists cached queries, their status and timestamps, and invalidates them.

![The debugger and the query inspector in the devtools shell](docs/devtools-shell-both.png)

Any devtool mounts the same way: `mountDevtool({ id, title, order, load })`, where `load` returns the tab's element (or a promise of it, to import its view lazily). Whichever devtool mounts first creates the shell. To set defaults, place the shell yourself: `<katha-devtools-shell data-katha-devtools-shell position="top" button-position="bottom-left">`.

---

## License

MIT
