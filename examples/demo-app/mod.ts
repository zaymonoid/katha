/**
 * The katha demo app, shared by the examples: a todo list, a fruit search and
 * a favourites list. It knows nothing of devtools: each example calls
 * {@linkcode startDemoApp} with its own store instrument layer (or none) and
 * wires its own tools to the returned store.
 *
 * Something for a debugger to show:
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
import { css, html, LitElement } from "lit";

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

export type State = Parameters<typeof reduce>[0];
export type Action = TodosAction | SearchAction | NoticeAction | QueriesAction;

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
// `restore` cleans up queries and mutations caught mid-flight when a
// debugger imports or commits a state.
const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process, restore: makeRestoredState }),
);

export interface DemoAppOptions {
  /**
   * A layer that instruments the app's store (it provides `StoreInstrument`),
   * e.g. `makeDebugger().layer`.
   * Default: none, the plain store.
   */
  readonly instrument?: Layer.Layer<never>;
  /** The page's heading, after "katha". Default `demo`. */
  readonly title?: string;
}

/**
 * Build the app's store (instrumented by `options.instrument`, if given) and
 * define `<demo-app>`, which renders it. Returns the store's handle — usable at
 * once, it attaches when the store is built — for the caller's tools.
 */
export const startDemoApp = (options: DemoAppOptions = {}): StoreHandle<State, Action> => {
  const { ref: store, attach } = createStoreRef<State, Action>(initialState);
  const runtime = ManagedRuntime.make(
    options.instrument ? Layer.provide(AppStoreLive, options.instrument) : AppStoreLive,
  );
  runtime.runPromise(AppStore).then(attach);
  if (styles.styleSheet) {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, styles.styleSheet];
  }
  customElements.define("demo-app", makeDemoApp(store, options.title ?? "demo"));
  return store;
};

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const makeDemoApp = (store: StoreHandle<State, Action>, title: string) =>
  class DemoApp extends LitElement {
    createRenderRoot() {
      return this;
    }

    private state = fromStore(this, store, (s) => s);

    private addTodo(e: Event) {
      e.preventDefault();
      const input = (e.target as HTMLFormElement).elements.namedItem("text") as HTMLInputElement;
      const text = input.value.trim();
      if (!text) return;
      store.dispatch({ id: "todos/added", data: { text } });
      input.value = "";
    }

    render() {
      const s = this.state.value;
      return html`
      <main>
        <h1>katha <span>${title}</span></h1>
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
                    @change=${() => store.dispatch({ id: "todos/toggled", data: { id: t.id } })}
                  />
                  ${t.text}
                </label>
                <span class="saved">${t.saved ? "saved" : "saving…"}</span>
                <button class="x" @click=${() => store.dispatch({ id: "todos/removed", data: { id: t.id } })}>×</button>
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
          store.dispatch({
            id: "search/changed",
            data: { text: (e.target as HTMLInputElement).value },
          })}
      />
      <div class="status ${entry?.status ?? ""}">
        “${s.search}” — ${status}${entry?.error ? `: ${entry.error}` : ""}
        ${
          entry?.status === "error"
            ? html`<button class="link" @click=${() => store.dispatch(fruitSearch.makeInvalidateAction({ key: s.search }))}>Retry</button>`
            : ""
        }
      </div>
      <ul class="results">
        ${(entry?.data ?? []).map(
          (fruit) => html`<li>
            <button
              class="star"
              title="Toggle favourite"
              @click=${() => store.dispatch(toggleFavourite.makeAction(fruit))}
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
        <button class="link" @click=${() => store.dispatch(favourites.makeInvalidateAction({ soft: true }))}>
          Refetch
        </button>
      </div>
      <ul class="results">
        ${(entry?.data ?? []).map(
          (fruit) => html`<li>
            <button class="star" title="Unfavourite" @click=${() => store.dispatch(toggleFavourite.makeAction(fruit))}>★</button>${fruit}
          </li>`,
        )}
      </ul>
    </section>`;
    }
  };

// ---------------------------------------------------------------------------
// Styles — the view renders into the light DOM, so the page gets them
// ---------------------------------------------------------------------------

const styles = css`
  body { margin: 0; font: 14px/1.5 system-ui, sans-serif; background: #f6f5f2; color: #222; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 24px 50vh; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  h1 span { color: #888; font-weight: 400; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  h2 small { color: #888; font-weight: 400; }
  section { background: #fff; border: 1px solid #e3e1dc; border-radius: 8px; padding: 14px 16px; margin-bottom: 14px; }
  form { display: flex; gap: 8px; }
  input:not([type]), input[name], .search { flex: 1; padding: 6px 8px; border: 1px solid #ccc; border-radius: 5px; font: inherit; }
  .search { width: 100%; box-sizing: border-box; }
  button { font: inherit; padding: 5px 12px; border-radius: 5px; border: 1px solid #bbb; background: #fafafa; cursor: pointer; }
  ul { list-style: none; padding: 0; margin: 8px 0 0; }
  .todos li { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid #f0eee9; }
  .todos li label { flex: 1; }
  .todos li.done label { text-decoration: line-through; color: #999; }
  .saved { font-size: 11px; color: #999; }
  .x { border: none; background: none; color: #c55; font-size: 16px; padding: 0 6px; }
  .status { font-size: 12px; color: #888; margin-top: 6px; }
  .status.loading { color: #b8860b; }
  .status.error { color: #c33; }
  .results { display: flex; flex-wrap: wrap; gap: 6px; }
  .results li { background: #eef3ff; border-radius: 12px; padding: 1px 10px; font-size: 13px; }
  .star { border: none; background: none; padding: 0 4px 0 0; color: #d4a017; }
  .link { border: none; background: none; padding: 0 0 0 8px; color: #36c; font-size: 12px; text-decoration: underline; }
  .error { color: #c33; }
  .notice { height: 28px; margin-bottom: 10px; padding: 4px 10px; border-radius: 6px; background: #e8f5e1; color: #3a6b24; box-sizing: border-box; }
  .notice.empty { background: none; }

`;
