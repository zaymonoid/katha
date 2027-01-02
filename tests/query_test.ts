/// <reference lib="deno.ns" />

import { assertEquals, assertStrictEquals } from "@std/assert";
import { Deferred, Effect } from "effect";
import { combineReducers, makeStore } from "../src/index.ts";
import {
  defineQuery,
  initialQueriesState,
  makeRestoredQueries,
  makeRestoredState,
  type QueriesState,
  type QueryState,
  queriesReducer,
  RESTORED_INTERRUPTED,
} from "../src/query.ts";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const settle = (predicate: () => boolean) =>
  Effect.gen(function* () {
    while (!predicate()) yield* Effect.yieldNow;
  }).pipe(Effect.timeout("500 millis"), Effect.orDie);

const letProcessSubscribe = Effect.yieldNow.pipe(Effect.repeat({ times: 5 }));

// Minimal app state for testing — just queries + a simple "nav" slice
type NavState = { selectedMonth: string | null };
type NavAction = { id: "select-month"; data: string };
const navReducer = (_s: NavState, a: NavAction): NavState | undefined => {
  if (a.id === "select-month") return { selectedMonth: a.data };
  return undefined;
};

const rootReducer = combineReducers({
  nav: navReducer,
  queries: queriesReducer,
});

type TestState = { nav: NavState; queries: QueriesState };

const initialState: TestState = {
  nav: { selectedMonth: null },
  queries: initialQueriesState,
};

// ---------------------------------------------------------------------------
// Reducer tests
// ---------------------------------------------------------------------------

Deno.test("katha/query/started on empty cache creates loading entry", () => {
  const state = queriesReducer(initialQueriesState, {
    id: "katha/query/started",
    data: { query: "summary", key: "2026-1:combined" },
  });
  assertEquals(state?.cache.summary?.["2026-1:combined"], {
    status: "loading",
    data: undefined,
    error: undefined,
    isFetching: true,
    isStale: false,
    dataUpdatedAt: undefined,
  });
});

Deno.test("katha/query/started on existing entry preserves data (SWR)", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: {
      summary: {
        "2026-1:combined": {
          status: "success",
          data: { total: 100 },
          error: undefined,
          isFetching: false,
          isStale: false,
          dataUpdatedAt: 1000,
        },
      },
    },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/started",
    data: { query: "summary", key: "2026-1:combined" },
  });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.data, { total: 100 });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.isFetching, true);
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.status, "success");
});

Deno.test("katha/query/success sets data and status", () => {
  const state = queriesReducer(initialQueriesState, {
    id: "katha/query/success",
    data: { query: "summary", key: "2026-1:combined", result: { total: 200 }, dataUpdatedAt: 9999 },
  });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.status, "success");
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.data, { total: 200 });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.isFetching, false);
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.dataUpdatedAt, 9999);
});

Deno.test("katha/query/error preserves stale data", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: {
      summary: {
        "2026-1:combined": {
          status: "success",
          data: { total: 100 },
          error: undefined,
          isFetching: true,
          isStale: false,
          dataUpdatedAt: 1000,
        },
      },
    },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/error",
    data: { query: "summary", key: "2026-1:combined", error: "Network error" },
  });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.status, "error");
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.data, { total: 100 });
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.error, "Network error");
  assertEquals(state?.cache.summary?.["2026-1:combined"]?.isFetching, false);
});

Deno.test("katha/query/invalidate removes matching entries", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: {
      summary: {
        "2026-1:combined": {
          status: "success",
          data: { total: 100 },
          error: undefined,
          isFetching: false,
          isStale: false,
          dataUpdatedAt: 1000,
        },
        "2026-2:combined": {
          status: "success",
          data: { total: 200 },
          error: undefined,
          isFetching: false,
          isStale: false,
          dataUpdatedAt: 2000,
        },
      },
      settlement: {
        "2026-1": {
          status: "success",
          data: { net: 50 },
          error: undefined,
          isFetching: false,
          isStale: false,
          dataUpdatedAt: 3000,
        },
      },
    },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary" },
  });
  assertEquals(state?.cache.summary?.["2026-1:combined"], undefined);
  assertEquals(state?.cache.summary?.["2026-2:combined"], undefined);
  assertEquals(state?.cache.settlement?.["2026-1"]?.data, { net: 50 });
});

Deno.test("unhandled action returns undefined (no change)", () => {
  const result = queriesReducer(initialQueriesState, {
    id: "some-other-action",
  } as unknown as Parameters<typeof queriesReducer>[1]);
  assertEquals(result, undefined);
});

// ---------------------------------------------------------------------------
// Soft invalidation reducer tests
// ---------------------------------------------------------------------------

const entry = (
  data: unknown,
  overrides: Partial<QueryState<unknown>> = {},
): QueryState<unknown> => ({
  status: "success",
  data,
  error: undefined,
  isFetching: false,
  isStale: false,
  dataUpdatedAt: 1000,
  ...overrides,
});

Deno.test("katha/query/invalidate soft marks matching entries stale, keeps data", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: {
      summary: { "2026-1": entry({ total: 100 }), "2026-2": entry({ total: 200 }) },
      settlement: { "2026-1": entry({ net: 50 }) },
    },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary", soft: true },
  });
  assertEquals(state?.cache.summary?.["2026-1"], entry({ total: 100 }, { isStale: true }));
  assertEquals(state?.cache.summary?.["2026-2"], entry({ total: 200 }, { isStale: true }));
  // Unrelated entries keep their identity
  assertStrictEquals(state?.cache.settlement?.["2026-1"], existing.cache.settlement?.["2026-1"]);
});

Deno.test("katha/query/invalidate soft with key marks only the exact entry", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: { summary: { "2026-1": entry({ total: 100 }), "2026-2": entry({ total: 200 }) } },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary", key: "2026-1", soft: true },
  });
  assertEquals(state?.cache.summary?.["2026-1"]?.isStale, true);
  assertStrictEquals(state?.cache.summary?.["2026-2"], existing.cache.summary?.["2026-2"]);
});

Deno.test("katha/query/invalidate hard with key deletes only the exact entry", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: { summary: { "2026-1": entry({ total: 100 }), "2026-2": entry({ total: 200 }) } },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary", key: "2026-1" },
  });
  assertEquals(state?.cache.summary?.["2026-1"], undefined);
  assertEquals(state?.cache.summary?.["2026-2"]?.data, { total: 200 });
});

Deno.test("katha/query/invalidate with no matching entries returns undefined (no change)", () => {
  const existing: QueriesState = {
    cache: { other: { "1": entry(1) } },
    overlays: [],
    mutations: {},
  };
  const soft = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary", soft: true },
  });
  assertEquals(soft, undefined);
  const hard = queriesReducer(existing, {
    id: "katha/query/invalidate",
    data: { query: "summary" },
  });
  assertEquals(hard, undefined);
});

Deno.test("katha/query/started clears isStale and keeps data (background refetch)", () => {
  const existing: QueriesState = {
    cache: { q: { "1": entry({ v: 1 }, { isStale: true }) } },
    overlays: [],
    mutations: {},
  };
  const state = queriesReducer(existing, {
    id: "katha/query/started",
    data: { query: "q", key: "1" },
  });
  assertEquals(state?.cache.q?.["1"], entry({ v: 1 }, { isFetching: true }));
});

Deno.test("katha/query/success preserves a stale flag set mid-flight", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: { q: { "1": entry({ v: 1 }, { isStale: true, isFetching: true }) } },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/success",
    data: { query: "q", key: "1", result: { v: 2 }, dataUpdatedAt: 2000 },
  });
  assertEquals(state?.cache.q?.["1"]?.isStale, true);
  assertEquals(state?.cache.q?.["1"]?.data, { v: 2 });
});

Deno.test("katha/query/error preserves a stale flag set mid-flight", () => {
  const existing: QueriesState = {
    overlays: [],
    mutations: {},
    cache: { q: { "1": entry({ v: 1 }, { isStale: true, isFetching: true }) } },
  };
  const state = queriesReducer(existing, {
    id: "katha/query/error",
    data: { query: "q", key: "1", error: "boom" },
  });
  assertEquals(state?.cache.q?.["1"]?.isStale, true);
  assertEquals(state?.cache.q?.["1"]?.data, { v: 1 });
});

// ---------------------------------------------------------------------------
// defineQuery tests
// ---------------------------------------------------------------------------

const testQuery = defineQuery<{ total: number }, TestState>("test", (state) => {
  if (!state.nav.selectedMonth) return null;
  return {
    key: `${state.nav.selectedMonth}:combined`,
    fetch: Effect.succeed({ total: 42 }),
  };
});

Deno.test("defineQuery select reads from cache with correct type", () => {
  const state: TestState = {
    nav: { selectedMonth: "2026-1" },
    queries: {
      overlays: [],
      mutations: {},
      cache: {
        test: {
          "2026-1:combined": {
            status: "success",
            data: { total: 42 },
            error: undefined,
            isFetching: false,
            isStale: false,
            dataUpdatedAt: 1000,
          },
        },
      },
    },
  };
  const result = testQuery.select(state);
  assertEquals(result?.data, { total: 42 });
  const _typed: QueryState<{ total: number }> | undefined = result;
});

Deno.test("defineQuery select returns undefined when derive returns null", () => {
  const state: TestState = {
    nav: { selectedMonth: null },
    queries: { cache: {}, overlays: [], mutations: {} },
  };
  const result = testQuery.select(state);
  assertEquals(result, undefined);
});

Deno.test("defineQuery select returns undefined on cache miss", () => {
  const state: TestState = {
    nav: { selectedMonth: "2026-1" },
    queries: { cache: {}, overlays: [], mutations: {} },
  };
  const result = testQuery.select(state);
  assertEquals(result, undefined);
});

Deno.test("defineQuery select finds cached entry when derive matches", () => {
  const state: TestState = {
    nav: { selectedMonth: "2026-1" },
    queries: {
      overlays: [],
      mutations: {},
      cache: {
        test: {
          "2026-1:combined": {
            status: "success",
            data: { total: 99 },
            error: undefined,
            isFetching: false,
            isStale: false,
            dataUpdatedAt: 1000,
          },
        },
      },
    },
  };
  const result = testQuery.select(state);
  assertEquals(result?.data, { total: 99 });
});

// ---------------------------------------------------------------------------
// Multi-key derive tests
// ---------------------------------------------------------------------------

type MultiState = { categories: string[]; queries: QueriesState };
const multiQuery = defineQuery<string[], MultiState>("multi", (state) =>
  state.categories.map((cat) => ({
    key: cat,
    fetch: Effect.succeed([cat]),
  })),
);

Deno.test("defineQuery with array derive returns multiple entries", () => {
  const state: MultiState = {
    categories: ["food", "transport"],
    queries: {
      overlays: [],
      mutations: {},
      cache: {
        multi: {
          food: {
            status: "success",
            data: ["food"],
            error: undefined,
            isFetching: false,
            isStale: false,
            dataUpdatedAt: 1000,
          },
        },
      },
    },
  };

  // selectByKey looks up specific entries
  assertEquals(multiQuery.selectByKey(state, "food")?.data, ["food"]);
  assertEquals(multiQuery.selectByKey(state, "transport"), undefined);
});

// ---------------------------------------------------------------------------
// Overload type guards — single-key has select, multi-key has selectByKey
// ---------------------------------------------------------------------------

// @ts-expect-error: single-key queries expose select, not selectByKey
testQuery.selectByKey?.(initialState, "key");
// @ts-expect-error: multi-key queries expose selectByKey, not select
multiQuery.select?.({ categories: [], queries: initialQueriesState });

// ---------------------------------------------------------------------------
// Process integration tests
// ---------------------------------------------------------------------------

Deno.test("process: reactive refetch on state change", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const q = defineQuery<{ total: number }, TestState>("reactive", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.sync(() => {
          fetchCount++;
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState,
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // No month selected → no fetch
    assertEquals(fetchCount, 0);

    // Select a month → triggers fetch
    store.handle.dispatch({ id: "select-month", data: "2026-1" });
    yield* settle(() => fetchCount === 1);
    assertEquals(fetchCount, 1);

    yield* settle(
      () => store.handle.getState().queries.cache.reactive?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.reactive?.["2026-1"]?.data, { total: 1 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: skip when key is already in cache", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const q = defineQuery<{ total: number }, TestState>("cached", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.sync(() => {
          fetchCount++;
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: {
        ...initialState,
        nav: { selectedMonth: "2026-1" },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Wait for initial reactive fetch
    yield* settle(() => fetchCount === 1);

    // Dispatch an unrelated action — shouldn't trigger a new fetch
    // since the key is already in cache
    store.handle.dispatch({ id: "select-month", data: "2026-1" }); // same month
    yield* Effect.sleep("50 millis");
    assertEquals(fetchCount, 1);
  }).pipe(Effect.scoped, Effect.runPromise));

// Shared multi-key test helpers
type CatState = { categories: string[]; queries: QueriesState };
type AddCategoryAction = { id: "add-category"; data: string };
const catReducer = (s: string[], a: AddCategoryAction): string[] | undefined => {
  if (a.id === "add-category") return [...s, a.data];
  return undefined;
};
const catRootReducer = combineReducers({
  categories: catReducer,
  queries: queriesReducer,
});
const catInitialState: CatState = { categories: [], queries: initialQueriesState };

Deno.test("process: multi-key derive fetches all entries", () =>
  Effect.gen(function* () {
    const fetchedKeys: string[] = [];
    const q = defineQuery<string, CatState>("multiKey", (state) =>
      state.categories.map((cat) => ({
        key: cat,
        fetch: Effect.sync(() => {
          fetchedKeys.push(cat);
          return cat;
        }),
      })),
    );

    const store = yield* makeStore({
      initialState: catInitialState,
      reduce: catRootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "add-category", data: "food" });
    yield* settle(() => fetchedKeys.includes("food"));

    store.handle.dispatch({ id: "add-category", data: "transport" });
    yield* settle(() => fetchedKeys.includes("transport"));

    assertEquals(fetchedKeys.sort(), ["food", "transport"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: multi-key initial load starts exactly one fetch per key", () =>
  Effect.gen(function* () {
    const started: string[] = [];
    const q = defineQuery<string, CatState>("oneEach", (state) =>
      state.categories.map((cat) => ({
        key: cat,
        fetch: Effect.gen(function* () {
          started.push(cat);
          yield* Effect.yieldNow.pipe(Effect.repeat({ times: 3 }));
          return cat;
        }),
      })),
    );

    const store = yield* makeStore({
      initialState: { ...catInitialState, categories: ["a", "b", "c", "d"] },
      reduce: catRootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* settle(
      () =>
        Object.values(store.handle.getState().queries.cache)
          .flatMap((byKey) => Object.values(byKey))
          .filter((e) => e.status === "success").length === 4,
    );
    yield* Effect.yieldNow.pipe(Effect.repeat({ times: 10 }));
    // A sibling's `started` must not make the reconciler see this key as absent and refork it.
    assertEquals(started, ["a", "b", "c", "d"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: empty array derive transitions to populated", () =>
  Effect.gen(function* () {
    const fetchedKeys: string[] = [];
    const q = defineQuery<string, CatState>("emptyStart", (state) =>
      state.categories.map((cat) => ({
        key: cat,
        fetch: Effect.sync(() => {
          fetchedKeys.push(cat);
          return cat;
        }),
      })),
    );

    const store = yield* makeStore({
      initialState: catInitialState, // categories: []
      reduce: catRootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Empty derive → no fetches
    assertEquals(fetchedKeys.length, 0);

    // Add first category → fetches it
    store.handle.dispatch({ id: "add-category", data: "food" });
    yield* settle(() => fetchedKeys.length === 1);
    assertEquals(fetchedKeys, ["food"]);

    yield* settle(
      () => store.handle.getState().queries.cache.emptyStart?.food?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.emptyStart?.food?.data, "food");
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: invalidation causes refetch", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const q = defineQuery<{ total: number }, TestState>("invalidated", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.sync(() => {
          fetchCount++;
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: {
        ...initialState,
        nav: { selectedMonth: "2026-1" },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Wait for initial fetch
    yield* settle(() => fetchCount === 1);

    // Invalidate — should trigger refetch
    store.handle.dispatch(q.makeInvalidateAction());
    yield* settle(() => fetchCount === 2);
    assertEquals(fetchCount, 2);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: SWR keeps data during refetch", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const resolveRef: { current: (() => void) | null } = { current: null };

    const q = defineQuery<{ total: number }, TestState>("swr", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          if (fetchCount === 2) {
            // Second fetch: wait for manual resolve
            yield* Effect.callback<void>((resume) => {
              resolveRef.current = () => resume(Effect.void);
            });
          }
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: {
        ...initialState,
        nav: { selectedMonth: "2026-1" },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Wait for initial fetch
    yield* settle(() => fetchCount === 1);
    yield* settle(
      () => store.handle.getState().queries.cache.swr?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.swr?.["2026-1"]?.data, { total: 1 });

    // Invalidate to trigger refetch
    store.handle.dispatch(q.makeInvalidateAction());

    // Wait for second fetch to start
    yield* settle(() => fetchCount === 2);

    // Resolve the second fetch
    yield* settle(() => resolveRef.current !== null);
    (resolveRef.current as () => void)();

    yield* settle(
      () => store.handle.getState().queries.cache.swr?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.swr?.["2026-1"]?.data, { total: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: invalidation interrupts in-flight fetch and refetches", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const resolveRefs: Array<() => void> = [];

    const q = defineQuery<{ total: number }, TestState>("interrupt", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          const current = fetchCount;
          yield* Effect.callback<void>((resume) => {
            resolveRefs[current - 1] = () => resume(Effect.void);
          });
          return { total: current };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: {
        ...initialState,
        nav: { selectedMonth: "2026-1" },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Wait for first fetch to start (blocked on manual resolve)
    yield* settle(() => fetchCount === 1);
    assertEquals(fetchCount, 1);

    // Invalidate while first fetch is in-flight
    store.handle.dispatch(q.makeInvalidateAction());

    // A second fetch should start — the first was interrupted
    yield* settle(() => fetchCount === 2);
    assertEquals(fetchCount, 2);

    // Resolve the second fetch
    yield* settle(() => resolveRefs[1] !== undefined);
    resolveRefs[1]();

    // Cache should contain the fresh result from the second fetch
    yield* settle(
      () => store.handle.getState().queries.cache.interrupt?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.interrupt?.["2026-1"]?.data, { total: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: a hard invalidate of a key no longer derived does not let its in-flight response land fresh", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const resolveRefs: Array<() => void> = [];

    const q = defineQuery<{ total: number }, TestState>("undrived", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          const current = fetchCount;
          yield* Effect.callback<void>((resume) => {
            resolveRefs[current - 1] = () => resume(Effect.void);
          });
          return { total: current };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: { ...initialState, nav: { selectedMonth: "2026-1" } },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;
    yield* settle(() => fetchCount === 1);

    // Navigate away: the reconciler no longer watches 2026-1, but its fetch is still out.
    store.handle.dispatch({ id: "select-month", data: "2026-2" });
    yield* settle(() => fetchCount === 2);
    store.handle.dispatch(q.makeInvalidateAction({ key: "2026-1" }));
    yield* settle(() => store.handle.getState().queries.cache.undrived?.["2026-1"] === undefined);

    // The pre-invalidation response lands: it must not be served as fresh.
    resolveRefs[0]();
    yield* settle(() => store.handle.getState().queries.cache.undrived?.["2026-1"] !== undefined);
    assertEquals(store.handle.getState().queries.cache.undrived?.["2026-1"]?.isStale, true);

    // Coming back refetches instead of showing the discarded data.
    store.handle.dispatch({ id: "select-month", data: "2026-1" });
    yield* settle(() => fetchCount === 3);
    resolveRefs[2]();
    yield* settle(
      () => store.handle.getState().queries.cache.undrived?.["2026-1"]?.isStale === false,
    );
    assertEquals(store.handle.getState().queries.cache.undrived?.["2026-1"]?.data, { total: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: fetch error dispatches katha/query/error and cleans up inflight", () =>
  Effect.gen(function* () {
    let fetchCount = 0;

    const q = defineQuery<{ total: number }, TestState>("erroring", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          if (fetchCount === 1) return yield* Effect.fail("network down");
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: {
        ...initialState,
        nav: { selectedMonth: "2026-1" },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // First fetch fails
    yield* settle(() => fetchCount === 1);
    yield* settle(
      () => store.handle.getState().queries.cache.erroring?.["2026-1"]?.status === "error",
    );

    const entry = store.handle.getState().queries.cache.erroring?.["2026-1"];
    assertEquals(entry?.status, "error");
    assertEquals(entry?.error, "network down");
    assertEquals(entry?.isFetching, false);

    // Invalidate — should be able to refetch (inflight was cleaned up)
    store.handle.dispatch(q.makeInvalidateAction());
    yield* settle(() => fetchCount === 2);
    yield* settle(
      () => store.handle.getState().queries.cache.erroring?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.erroring?.["2026-1"]?.data, { total: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: multi-key invalidation interrupts all in-flight fetches", () =>
  Effect.gen(function* () {
    const fetchCounts: Record<string, number> = {};
    // Always holds the latest resolve for each key — earlier attempts are
    // abandoned (interrupted), so we only ever need to resolve the final one.
    const latestResolve: Record<string, () => void> = {};

    const q = defineQuery<string, CatState>("multiInv", (state) =>
      state.categories.map((cat) => ({
        key: cat,
        fetch: Effect.gen(function* () {
          fetchCounts[cat] = (fetchCounts[cat] ?? 0) + 1;
          const attempt = fetchCounts[cat];
          yield* Effect.callback<void>((resume) => {
            latestResolve[cat] = () => resume(Effect.void);
          });
          return `${cat}-${attempt}`;
        }),
      })),
    );

    const store = yield* makeStore({
      initialState: { ...catInitialState, categories: ["food", "transport"] },
      reduce: catRootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;

    // Both fetches start, blocked on manual resolve
    yield* settle(() => fetchCounts.food >= 1 && fetchCounts.transport >= 1);

    // Invalidate all — both in-flight fetches should be interrupted and refetched
    store.handle.dispatch(q.makeInvalidateAction());

    // Each key gets at least one post-invalidation fetch (may be >2 total due
    // to cascading reconciles — see review note on stale currentInflight snapshot)
    yield* settle(() => fetchCounts.food >= 2 && fetchCounts.transport >= 2);

    // Resolve the latest fetch for each key
    yield* settle(() => latestResolve.food !== undefined && latestResolve.transport !== undefined);
    latestResolve.food();
    latestResolve.transport();

    yield* settle(
      () =>
        store.handle.getState().queries.cache.multiInv?.food?.status === "success" &&
        store.handle.getState().queries.cache.multiInv?.transport?.status === "success",
    );

    // Both entries hold data from a post-invalidation fetch
    const foodData = store.handle.getState().queries.cache.multiInv?.food?.data as string;
    const transportData = store.handle.getState().queries.cache.multiInv?.transport?.data as string;
    assertEquals(foodData.startsWith("food-"), true);
    assertEquals(transportData.startsWith("transport-"), true);
    // Attempt number > 1 confirms the original fetch was interrupted
    assertEquals(Number(foodData.split("-")[1]) >= 2, true);
    assertEquals(Number(transportData.split("-")[1]) >= 2, true);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// Soft invalidation process tests
// ---------------------------------------------------------------------------

Deno.test("process: soft invalidation refetches in background, data never leaves cache", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const resolveRef: { current: (() => void) | null } = { current: null };

    const q = defineQuery<{ total: number }, TestState>("softbg", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          const current = fetchCount;
          if (current > 1) {
            yield* Effect.callback<void>((resume) => {
              resolveRef.current = () => resume(Effect.void);
            });
          }
          return { total: current };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: { ...initialState, nav: { selectedMonth: "2026-1" } },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;
    yield* settle(
      () => store.handle.getState().queries.cache.softbg?.["2026-1"]?.data !== undefined,
    );

    store.handle.dispatch(q.makeInvalidateAction({ soft: true }));
    yield* settle(() => fetchCount >= 2 && resolveRef.current !== null);

    // Mid-refetch: stale data still served, background fetch flagged
    const during = store.handle.getState().queries.cache.softbg?.["2026-1"];
    assertEquals(during?.data, { total: 1 });
    assertEquals(during?.status, "success");
    assertEquals(during?.isFetching, true);

    (resolveRef.current as () => void)();
    yield* settle(
      () =>
        (store.handle.getState().queries.cache.softbg?.["2026-1"]?.data as { total: number })
          ?.total === 2,
    );
    assertEquals(store.handle.getState().queries.cache.softbg?.["2026-1"]?.isFetching, false);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: soft invalidation mid-refetch interrupts and reforks", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const latestResolve: { current: (() => void) | null } = { current: null };

    const q = defineQuery<{ total: number }, TestState>("softint", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          const current = fetchCount;
          if (current > 1) {
            yield* Effect.callback<void>((resume) => {
              latestResolve.current = () => resume(Effect.void);
            });
          }
          return { total: current };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: { ...initialState, nav: { selectedMonth: "2026-1" } },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;
    yield* settle(
      () => store.handle.getState().queries.cache.softint?.["2026-1"]?.data !== undefined,
    );

    store.handle.dispatch(q.makeInvalidateAction({ soft: true }));
    yield* settle(() => fetchCount >= 2);

    // Second soft invalidate while the refetch is in flight — interrupt + refork
    store.handle.dispatch(q.makeInvalidateAction({ soft: true }));
    yield* settle(() => fetchCount >= 3);

    // Data retained across both refetch generations
    assertEquals(store.handle.getState().queries.cache.softint?.["2026-1"]?.data, { total: 1 });

    yield* settle(() => latestResolve.current !== null);
    (latestResolve.current as () => void)();
    yield* settle(
      () =>
        ((store.handle.getState().queries.cache.softint?.["2026-1"]?.data as { total: number })
          ?.total ?? 0) >= 3,
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: a defect in fetch records katha/query/error instead of fetching forever", () =>
  Effect.gen(function* () {
    // A rejected promise is a defect, not a typed failure — it must still
    // clear isFetching and record the error, or the entry is stuck for good.
    const q = defineQuery<{ total: number }, TestState>("defect", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.promise<{ total: number }>(() => Promise.reject(new Error("boom"))),
      };
    });

    const store = yield* makeStore({
      initialState: { ...initialState, nav: { selectedMonth: "2026-1" } },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;
    yield* settle(
      () => store.handle.getState().queries.cache.defect?.["2026-1"]?.status === "error",
    );
    const entry = store.handle.getState().queries.cache.defect?.["2026-1"];
    assertEquals(entry?.isFetching, false);
    assertEquals(entry?.error, "Error: boom");
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: soft invalidation on error entry refetches", () =>
  Effect.gen(function* () {
    let fetchCount = 0;

    const q = defineQuery<{ total: number }, TestState>("softerr", (state) => {
      if (!state.nav.selectedMonth) return null;
      return {
        key: state.nav.selectedMonth,
        fetch: Effect.gen(function* () {
          fetchCount++;
          if (fetchCount === 1) return yield* Effect.fail("network down");
          return { total: fetchCount };
        }),
      };
    });

    const store = yield* makeStore({
      initialState: { ...initialState, nav: { selectedMonth: "2026-1" } },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });

    yield* letProcessSubscribe;
    yield* settle(
      () => store.handle.getState().queries.cache.softerr?.["2026-1"]?.status === "error",
    );

    store.handle.dispatch(q.makeInvalidateAction({ soft: true }));
    yield* settle(
      () => store.handle.getState().queries.cache.softerr?.["2026-1"]?.status === "success",
    );
    assertEquals(store.handle.getState().queries.cache.softerr?.["2026-1"]?.data, { total: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// Orphaned fetching entries (no debugger involved)
// ---------------------------------------------------------------------------

const fetchingEntry: QueryState<unknown> = {
  status: "loading",
  data: undefined,
  error: undefined,
  isFetching: true,
  isStale: false,
  dataUpdatedAt: undefined,
};

Deno.test("process: an initial state claiming a fetch is fetched once (hydrated mid-fetch)", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const q = defineQuery<{ total: number }, TestState>("hydrated", (state) =>
      state.nav.selectedMonth === null
        ? null
        : { key: state.nav.selectedMonth, fetch: Effect.sync(() => ({ total: ++fetchCount })) },
    );
    const store = yield* makeStore({
      initialState: {
        nav: { selectedMonth: "2026-1" },
        queries: { ...initialQueriesState, cache: { hydrated: { "2026-1": fetchingEntry } } },
      },
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });
    const entry = () => store.handle.getState().queries.cache.hydrated?.["2026-1"];
    yield* settle(() => entry()?.status === "success");
    store.handle.put({ id: "select-month", data: "2026-1" });
    yield* Effect.yieldNow.pipe(Effect.repeat({ times: 50 }));
    assertEquals(fetchCount, 1);
    assertEquals(entry()?.isFetching, false);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: a fetch in flight is not taken for an orphan, however often state changes", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const gate = yield* Deferred.make<void>();
    const q = defineQuery<{ total: number }, TestState>("slow", (state) =>
      state.nav.selectedMonth === null
        ? null
        : {
            key: "k",
            fetch: Effect.gen(function* () {
              fetchCount++;
              yield* Deferred.await(gate);
              return { total: fetchCount };
            }),
          },
    );
    const store = yield* makeStore({
      initialState,
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });
    yield* letProcessSubscribe;
    for (let i = 0; i < 20; i++) {
      store.handle.put({ id: "select-month", data: `m${i}` });
      yield* Effect.yieldNow;
    }
    yield* Deferred.succeed(gate, undefined);
    yield* settle(() => store.handle.getState().queries.cache.slow?.k?.status === "success");
    store.handle.put({ id: "select-month", data: "again" });
    yield* Effect.yieldNow.pipe(Effect.repeat({ times: 50 }));
    assertEquals(fetchCount, 1);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process: a fetch that interrupts itself is not retried on every state change", () =>
  Effect.gen(function* () {
    let fetchCount = 0;
    const q = defineQuery<{ total: number }, TestState>("gaveUp", (state) =>
      state.nav.selectedMonth === null
        ? null
        : {
            key: "k",
            fetch: Effect.suspend(() => {
              fetchCount++;
              return Effect.interrupt;
            }),
          },
    );
    const store = yield* makeStore({
      initialState,
      reduce: rootReducer,
      process: (ctx) => q.process(ctx),
    });
    yield* letProcessSubscribe;
    store.handle.put({ id: "select-month", data: "a" });
    yield* settle(() => fetchCount === 1);
    for (let i = 0; i < 5; i++) {
      store.handle.put({ id: "select-month", data: `m${i}` });
      yield* Effect.yieldNow.pipe(Effect.repeat({ times: 10 }));
    }
    // As before orphans were refetched: an interrupted fetch reports nothing,
    // so its entry keeps `isFetching` until something invalidates it.
    assertEquals(fetchCount, 1);
    assertEquals(store.handle.getState().queries.cache.gaveUp?.k?.isFetching, true);
    store.handle.put(q.makeInvalidateAction({ soft: true }));
    yield* settle(() => fetchCount === 2);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// makeRestoredQueries
// ---------------------------------------------------------------------------

const settled: QueryState<unknown> = {
  status: "success",
  data: { name: "Ada" },
  error: undefined,
  isFetching: false,
  isStale: false,
  dataUpdatedAt: 1,
};

Deno.test("makeRestoredQueries returns the same state when nothing is in progress", () => {
  const state: QueriesState = {
    cache: { user: { "1": settled } },
    overlays: [],
    mutations: { rename: { status: "success", intentId: "i", variables: "Bob", submittedAt: 1 } },
  };
  assertStrictEquals(makeRestoredQueries(state), state);
  const app = { nav: { selectedMonth: null }, queries: state };
  assertStrictEquals(makeRestoredState(app), app);
});

Deno.test("makeRestoredQueries turns fetching entries stale, keeping their data", () => {
  const refetching = { ...settled, isFetching: true };
  const restored = makeRestoredQueries({
    ...initialQueriesState,
    cache: { user: { "1": fetchingEntry, "2": refetching, "3": settled } },
  });
  assertEquals(restored.cache.user, {
    "1": { ...fetchingEntry, isFetching: false, isStale: true },
    "2": { ...settled, isStale: true },
    "3": settled,
  });
});

Deno.test("makeRestoredQueries ends pending intents as errors would, and keeps settling ones", () => {
  const restored = makeRestoredQueries({
    cache: { user: { "1": settled, "2": { ...settled, isStale: true } } },
    overlays: [
      {
        intentId: "p",
        mutation: "rename",
        variables: "Bob",
        phase: "pending",
        targets: [{ query: "user", key: "1" }],
      },
      {
        intentId: "s",
        mutation: "retitle",
        variables: "Dr",
        phase: "settling",
        targets: [{ query: "user", key: "2" }],
      },
    ],
    mutations: {
      rename: { status: "pending", intentId: "p", variables: "Bob", submittedAt: 5 },
      retitle: { status: "success", intentId: "s", variables: "Dr", submittedAt: 4 },
    },
  });
  assertEquals(
    restored.overlays.map((i) => i.intentId),
    ["s"],
  );
  assertEquals(restored.cache.user?.["1"]?.isStale, true);
  assertEquals(restored.mutations.rename, {
    status: "error",
    intentId: "p",
    variables: "Bob",
    submittedAt: 5,
    error: RESTORED_INTERRUPTED,
  });
  assertEquals(restored.mutations.retitle.status, "success");
});
