/**
 * katha devtools demo — a todo list and a fruit search, instrumented with
 * `makeDevtools` and inspected with `<katha-devtools>`.
 *
 * The processes are there to give the debugger something to show:
 * - `search/queryChanged` → takeLatest → a fake API with random latency, so
 *   typing fast interrupts in-flight searches;
 * - `todos/added` → takeEvery → a fake save → `todos/saved` → `notice/shown`
 *   → debounce → `notice/cleared`: a three-deep saga chain.
 */

import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { html, LitElement } from "lit";
import { combinators, createStoreRef, makeStore } from "../../src/index.ts";
import { fromStore } from "../../src/lit.ts";
import type { Process, Store, StoreHandle } from "../../src/types.ts";

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

interface Todo {
  readonly id: number;
  readonly text: string;
  readonly done: boolean;
  readonly saved: boolean;
}

interface State {
  readonly todos: readonly Todo[];
  readonly nextId: number;
  readonly search: {
    readonly query: string;
    readonly status: "idle" | "loading" | "done" | "error";
    readonly results: readonly string[];
    readonly error: string | null;
  };
  readonly notice: string | null;
}

type Action =
  | { readonly id: "todos/added"; readonly data: { readonly text: string } }
  | { readonly id: "todos/toggled"; readonly data: { readonly id: number } }
  | { readonly id: "todos/removed"; readonly data: { readonly id: number } }
  | { readonly id: "todos/saved"; readonly data: { readonly id: number } }
  | { readonly id: "search/queryChanged"; readonly data: { readonly query: string } }
  | { readonly id: "search/succeeded"; readonly data: { readonly results: readonly string[] } }
  | { readonly id: "search/failed"; readonly data: { readonly error: string } }
  | { readonly id: "notice/shown"; readonly data: { readonly text: string } }
  | { readonly id: "notice/cleared" };

const initialState: State = {
  todos: [
    { id: 1, text: "Try time travel", done: false, saved: true },
    { id: 2, text: "Skip an action", done: false, saved: true },
  ],
  nextId: 3,
  search: { query: "", status: "idle", results: [], error: null },
  notice: null,
};

const reduce = (s: State, a: Action): State | undefined => {
  switch (a.id) {
    case "todos/added":
      return {
        ...s,
        nextId: s.nextId + 1,
        todos: [...s.todos, { id: s.nextId, text: a.data.text, done: false, saved: false }],
      };
    case "todos/toggled":
      return {
        ...s,
        todos: s.todos.map((t) => (t.id === a.data.id ? { ...t, done: !t.done } : t)),
      };
    case "todos/removed":
      return { ...s, todos: s.todos.filter((t) => t.id !== a.data.id) };
    case "todos/saved":
      return {
        ...s,
        todos: s.todos.map((t) => (t.id === a.data.id ? { ...t, saved: true } : t)),
      };
    case "search/queryChanged":
      return {
        ...s,
        search: { ...s.search, query: a.data.query, status: a.data.query ? "loading" : "idle" },
      };
    case "search/succeeded":
      return {
        ...s,
        search: { ...s.search, status: "done", results: a.data.results, error: null },
      };
    case "search/failed":
      return { ...s, search: { ...s.search, status: "error", results: [], error: a.data.error } };
    case "notice/shown":
      return { ...s, notice: a.data.text };
    case "notice/cleared":
      return { ...s, notice: null };
  }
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

/** Search with 250–850ms of latency; a query containing "!" fails. */
const searchFruit = (query: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep(250 + Math.random() * 600);
    if (query.includes("!")) return yield* Effect.fail(`Bad query: ${query}`);
    return FRUIT.filter((f) => f.includes(query.toLowerCase()));
  });

// ---------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------

const { takeLatest, takeEvery, debounce } = combinators<State, Action>();

const search = takeLatest(["search/queryChanged"], (action, ctx) =>
  action.data.query === ""
    ? Effect.void
    : searchFruit(action.data.query).pipe(
        Effect.matchEffect({
          onSuccess: (results) => ctx.put({ id: "search/succeeded", data: { results } }),
          onFailure: (error) => ctx.put({ id: "search/failed", data: { error } }),
        }),
      ),
);

const save = takeEvery(["todos/added"], (_action, ctx, state) =>
  Effect.gen(function* () {
    yield* Effect.sleep(300);
    yield* ctx.put({ id: "todos/saved", data: { id: state.nextId - 1 } });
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
    yield* search(ctx);
    yield* save(ctx);
    yield* notify(ctx);
    yield* clearNotice(ctx);
  });

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

class AppStore extends Context.Service<AppStore, Store<State, Action>>()("AppStore") {}

// The app's store layer, exactly as without devtools.
const AppStoreLive = Layer.effect(AppStore, makeStore({ initialState, reduce, process }));

// Devtools are optional twice over: made only when enabled (here, unless the
// URL says ?devtools=off; in an app, typically `import.meta.env.DEV`), and
// attached only by providing their layer. Imported dynamically so a build
// without them doesn't bundle them.
const devtoolsEnabled = new URLSearchParams(location.search).get("devtools") !== "off";
const devtools = devtoolsEnabled
  ? (await import("../../src/devtools.ts")).makeDevtools()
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
            ${s.todos.map(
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
        <section>
          <h2>Fruit search <small>(takeLatest — type fast; "!" fails)</small></h2>
          <input
            class="search"
            placeholder="Search fruit…"
            @input=${(e: Event) =>
              store.put({
                id: "search/queryChanged",
                data: { query: (e.target as HTMLInputElement).value },
              })}
          />
          <div class="status ${s.search.status}">“${s.search.query}” — ${s.search.status}${s.search.error ? `: ${s.search.error}` : ""}</div>
          <ul class="results">
            ${s.search.results.map((r) => html`<li>${r}</li>`)}
          </ul>
        </section>
      </main>
    `;
  }
}

customElements.define("demo-app", DemoApp);

if (devtools) {
  await import("../../src/devtools-panel.ts");
  const panel = document.createElement("katha-devtools");
  panel.setAttribute("open", "");
  panel.devtools = devtools.handle;
  panel.store = store;
  document.body.append(panel);
}
