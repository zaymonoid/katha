/**
 * katha devtools demo — a todo list and a fruit search, instrumented with
 * `makeDevtools` and inspected with the store debugger and the query devtools,
 * two tabs of katha's shared devtools frame.
 *
 * Something for the debugger to show:
 * - the fruit search is a `katha/query` query keyed by the search text: the
 *   reconciler fetches each new text from a fake API with random latency, and
 *   caches every result (retype an old search: no fetch). A text containing
 *   "!" fails; Retry invalidates the entry;
 * - favourites are a second query, changed by an optimistic mutation — the
 *   star flips at once, then the server confirms and the query refetches.
 *   Berries fail to save, to show the rollback;
 * - `todos/added` → takeEvery → a fake save → `todos/saved` → `notice/shown`
 *   → debounce → `notice/cleared`: a three-deep saga chain.
 */

import type { Process, Store, StoreHandle } from "@zaymonoid/katha";
import { combinators, combineReducers, createStoreRef, makeStore } from "@zaymonoid/katha";
import { fromStore } from "@zaymonoid/katha/lit";
import {
  defineMutation,
  defineQuery,
  initialQueriesState,
  makeRestoredState,
  type QueriesAction,
  queriesReducer,
} from "@zaymonoid/katha/query";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { html, LitElement } from "lit";

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

interface Todo {
  readonly id: number;
  readonly text: string;
  readonly done: boolean;
  readonly saved: boolean;
}

interface Todos {
  readonly items: readonly Todo[];
  readonly nextId: number;
}

type TodosAction =
  | { readonly id: "todos/added"; readonly data: { readonly text: string } }
  | { readonly id: "todos/toggled"; readonly data: { readonly id: number } }
  | { readonly id: "todos/removed"; readonly data: { readonly id: number } }
  | { readonly id: "todos/saved"; readonly data: { readonly id: number } };

const reduceTodos = (s: Todos, a: TodosAction): Todos | undefined => {
  switch (a.id) {
    case "todos/added":
      return {
        nextId: s.nextId + 1,
        items: [...s.items, { id: s.nextId, text: a.data.text, done: false, saved: false }],
      };
    case "todos/toggled":
      return {
        ...s,
        items: s.items.map((t) => (t.id === a.data.id ? { ...t, done: !t.done } : t)),
      };
    case "todos/removed":
      return { ...s, items: s.items.filter((t) => t.id !== a.data.id) };
    case "todos/saved":
      return {
        ...s,
        items: s.items.map((t) => (t.id === a.data.id ? { ...t, saved: true } : t)),
      };
    default:
      return undefined;
  }
};

/** The search text; its results live in the query cache. */
type SearchAction = { readonly id: "search/changed"; readonly data: { readonly text: string } };

const reduceSearch = (_s: string, a: SearchAction): string | undefined =>
  a.id === "search/changed" ? a.data.text : undefined;

type NoticeAction =
  | { readonly id: "notice/shown"; readonly data: { readonly text: string } }
  | { readonly id: "notice/cleared" };

const reduceNotice = (_s: string | null, a: NoticeAction): string | null | undefined => {
  switch (a.id) {
    case "notice/shown":
      return a.data.text;
    case "notice/cleared":
      return null;
    default:
      return undefined;
  }
};

const reduce = combineReducers({
  todos: reduceTodos,
  search: reduceSearch,
  notice: reduceNotice,
  queries: queriesReducer,
});

type State = Parameters<typeof reduce>[0];
type Action = TodosAction | SearchAction | NoticeAction | QueriesAction;

const initialState: State = {
  todos: {
    items: [
      { id: 1, text: "Try time travel", done: false, saved: true },
      { id: 2, text: "Follow a saga chain", done: false, saved: true },
    ],
    nextId: 3,
  },
  search: "",
  notice: null,
  queries: initialQueriesState,
};

// ---------------------------------------------------------------------------
// Fake API
// ---------------------------------------------------------------------------

const FRUIT = [
  "apple",
  "apricot",
  "avocado",
  "banana",
  "blackberry",
  "blueberry",
  "cherry",
  "coconut",
  "cranberry",
  "date",
  "dragonfruit",
  "fig",
  "grape",
  "grapefruit",
  "guava",
  "kiwi",
  "lemon",
  "lime",
  "lychee",
  "mango",
  "melon",
  "nectarine",
  "orange",
  "papaya",
  "passionfruit",
  "peach",
  "pear",
  "pineapple",
  "plum",
  "pomegranate",
  "raspberry",
  "strawberry",
  "tangerine",
];

/** Search with 250–850ms of latency; a text containing "!" fails. */
const searchFruit = (text: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep(250 + Math.random() * 600);
    if (text.includes("!")) return yield* Effect.fail(`Bad search: ${text}`);
    return FRUIT.filter((f) => f.includes(text.toLowerCase()));
  });

/** The server's favourites. */
let serverFavourites: readonly string[] = ["mango"];

const fetchFavourites = Effect.gen(function* () {
  yield* Effect.sleep(200 + Math.random() * 300);
  return serverFavourites;
});

/** Toggle a favourite after 600ms; berries fail. */
const saveFavourite = (fruit: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep(600);
    if (fruit.includes("berry")) return yield* Effect.fail(`Can't save ${fruit}`);
    serverFavourites = toggled(serverFavourites, fruit);
  });

const toggled = (list: readonly string[], fruit: string): readonly string[] =>
  list.includes(fruit) ? list.filter((f) => f !== fruit) : [...list, fruit].sort();

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Results for the current search text, cached per text. */
const fruitSearch = defineQuery("fruitSearch", (s: State) =>
  s.search === "" ? null : { key: s.search, fetch: searchFruit(s.search) },
);

const favourites = defineQuery("favourites", (_s: State) => ({
  key: "all",
  fetch: fetchFavourites,
}));

/** Flips the star at once; on success favourites refetch, on failure it flips back. */
const toggleFavourite = defineMutation("toggleFavourite", {
  query: favourites,
  optimistic: toggled,
  run: saveFavourite,
});

// ---------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------

const { takeEvery, debounce } = combinators<State, Action>();

const save = takeEvery(["todos/added"], (_action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(300);
    yield* ctx.put({ id: "todos/saved", data: { id: state.todos.nextId - 1 } });
  }),
);

const notify = takeEvery(["todos/saved"], (action, ctx) =>
  ctx.put({ id: "notice/shown", data: { text: `Saved todo #${action.data.id}` } }),
);

const clearNotice = debounce("1500 millis", ["notice/shown"], (_action, ctx) =>
  ctx.put({ id: "notice/cleared" }),
);

const process: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* fruitSearch.process(ctx);
    yield* favourites.process(ctx);
    yield* toggleFavourite.process(ctx);
    yield* save(ctx);
    yield* notify(ctx);
    yield* clearNotice(ctx);
  });

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

class AppStore extends Context.Service<AppStore, Store<State, Action>>()("AppStore") {}

// The app's store layer, exactly as without devtools.
// `restore` cleans up queries and mutations caught mid-flight when the
// debugger imports or commits a state.
const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process, restore: makeRestoredState }),
);

// Devtools are optional twice over: made only when enabled, and attached only
// by providing their layer. Imported dynamically so a build without them
// doesn't bundle them.
const devtoolsEnabled = true;
const devtools = devtoolsEnabled
  ? (await import("@zaymonoid/katha/devtools")).makeDevtools()
  : undefined;

const { ref: store, attach } = createStoreRef<State, Action>(initialState);
const runtime = ManagedRuntime.make(
  devtools ? Layer.provide(AppStoreLive, devtools.layer) : AppStoreLive,
);
runtime.runPromise(AppStore).then(attach);

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

class DemoApp extends LitElement {
  createRenderRoot() {
    return this;
  }

  private state = fromStore(this, store as StoreHandle<State, Action>, (s) => s);

  private addTodo(e: Event) {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).elements.namedItem("text") as HTMLInputElement;
    const text = input.value.trim();
    if (!text) return;
    store.put({ id: "todos/added", data: { text } });
    input.value = "";
  }

  render() {
    const s = this.state.value;
    return html`
      <main>
        <h1>katha <span>devtools demo</span></h1>
        ${s.notice ? html`<div class="notice">${s.notice}</div>` : html`<div class="notice empty"></div>`}
        <section>
          <h2>Todos</h2>
          <form @submit=${this.addTodo}>
            <input name="text" placeholder="What needs doing?" autocomplete="off" />
            <button>Add</button>
          </form>
          <ul class="todos">
            ${s.todos.items.map(
              (t) => html`<li class=${t.done ? "done" : ""}>
                <label>
                  <input
                    type="checkbox"
                    .checked=${t.done}
                    @change=${() => store.put({ id: "todos/toggled", data: { id: t.id } })}
                  />
                  ${t.text}
                </label>
                <span class="saved">${t.saved ? "saved" : "saving…"}</span>
                <button class="x" @click=${() => store.put({ id: "todos/removed", data: { id: t.id } })}>×</button>
              </li>`,
            )}
          </ul>
        </section>
        ${this.renderSearch(s)}
        ${this.renderFavourites(s)}
      </main>
    `;
  }

  private renderSearch(s: State) {
    const entry = fruitSearch.select(s);
    const favs = favourites.select(s)?.data ?? [];
    const status =
      s.search === ""
        ? "idle"
        : entry === undefined
          ? "loading"
          : entry.isFetching
            ? `${entry.status}, fetching`
            : entry.status;
    return html`<section>
      <h2>Fruit search <small>(katha/query — cached per text; "!" fails)</small></h2>
      <input
        class="search"
        placeholder="Search fruit…"
        .value=${s.search}
        @input=${(e: Event) =>
          store.put({ id: "search/changed", data: { text: (e.target as HTMLInputElement).value } })}
      />
      <div class="status ${entry?.status ?? ""}">
        “${s.search}” — ${status}${entry?.error ? `: ${entry.error}` : ""}
        ${
          entry?.status === "error"
            ? html`<button class="link" @click=${() => store.put(fruitSearch.makeInvalidateAction({ key: s.search }))}>Retry</button>`
            : ""
        }
      </div>
      <ul class="results">
        ${(entry?.data ?? []).map(
          (fruit) => html`<li>
            <button
              class="star"
              title="Toggle favourite"
              @click=${() => store.put(toggleFavourite.makeAction(fruit))}
            >${favs.includes(fruit) ? "★" : "☆"}</button>${fruit}
          </li>`,
        )}
      </ul>
    </section>`;
  }

  private renderFavourites(s: State) {
    const entry = favourites.select(s);
    const run = toggleFavourite.select(s);
    const status =
      entry === undefined
        ? "loading"
        : [
            entry.status,
            entry.isFetching && "fetching",
            entry.isStale && "stale",
            run.status === "pending" && `saving ${run.variables}…`,
          ]
            .filter(Boolean)
            .join(", ");
    return html`<section>
      <h2>Favourites <small>(optimistic mutation — berries fail)</small></h2>
      <div class="status">
        ${status}${run.status === "error" ? html` — <span class="error">${run.error}</span>` : ""}
        <button class="link" @click=${() => store.put(favourites.makeInvalidateAction({ soft: true }))}>
          Refetch
        </button>
      </div>
      <ul class="results">
        ${(entry?.data ?? []).map(
          (fruit) => html`<li>
            <button class="star" title="Unfavourite" @click=${() => store.put(toggleFavourite.makeAction(fruit))}>★</button>${fruit}
          </li>`,
        )}
      </ul>
    </section>`;
  }
}

customElements.define("demo-app", DemoApp);

if (devtools) {
  // Each tool mounts a tab into the one shared devtools frame; whichever
  // loads first creates it, and either works alone: `?tools=store` or
  // `?tools=query` mounts just one. Each is a chunk of its own, loaded only
  // when enabled.
  const tools = new URLSearchParams(location.search).get("tools")?.split(",") ?? ["store", "query"];
  await Promise.all([
    tools.includes("store") &&
      import("@zaymonoid/katha/devtools-panel").then(({ mountStoreDevtools }) =>
        mountStoreDevtools({ devtools: devtools.handle, store }),
      ),
    tools.includes("query") &&
      import("@zaymonoid/katha/query-devtools").then(({ mountQueryDevtools }) =>
        mountQueryDevtools({ store }),
      ),
  ]);
}
