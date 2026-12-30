/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import { Context, Effect, Layer, type Scope } from "effect";
import { combineReducers, makeStore, type StoreHandle } from "../src/index.ts";
import {
  defineMutation,
  defineQuery,
  initialQueriesState,
  onQuery,
  onQueryKey,
  type QueriesAction,
  type QueriesState,
  type QueryEntry,
  queriesReducer,
} from "../src/query.ts";
import { useMutation } from "../src/react.ts";
import { letProcessSubscribe, settle } from "./test-helpers.ts";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

type AppState = { queries: QueriesState };
const reduce = combineReducers({ queries: queriesReducer });
const initialState: AppState = { queries: initialQueriesState };

class Api extends Context.Service<
  Api,
  {
    readonly fetchName: Effect.Effect<string>;
    readonly rename: (name: string) => Effect.Effect<void>;
  }
>()("test/Api") {}

class Cache extends Context.Service<Cache, { readonly read: Effect.Effect<string> }>()(
  "test/Cache",
) {}

/** A fake Api over one mutable name, provided to the store — never to a definition. */
const fakeApi = (initial: string) => {
  const server = { name: initial };
  const layer = Layer.succeed(Api, {
    fetchName: Effect.sync(() => server.name),
    rename: (name) =>
      Effect.sync(() => {
        server.name = name;
      }),
  });
  return { server, layer };
};

/** A scoped resource that records its acquire and release. */
const resource = (log: string[], label: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      log.push(`acquire ${label}`);
    }),
    () =>
      Effect.sync(() => {
        log.push(`release ${label}`);
      }),
  );

// ---------------------------------------------------------------------------
// Runtime: requirements are met by whatever the store is built with
// ---------------------------------------------------------------------------

Deno.test("requirements: a query's fetch reads a service provided to the store", () =>
  Effect.gen(function* () {
    const q = defineQuery("rqUser", (_: AppState) => ({
      key: "1",
      fetch: Effect.flatMap(Api, (api) => api.fetchName),
    }));

    const store = yield* makeStore({ initialState, reduce, process: q.process });
    yield* letProcessSubscribe;

    yield* settle(() => q.select(store.handle.getState())?.status === "success");
    assertEquals(q.select(store.handle.getState())?.data, "Ada");
  }).pipe(Effect.scoped, Effect.provide(fakeApi("Ada").layer), Effect.runPromise));

Deno.test("requirements: a mutation's run reads a service provided to the store", () => {
  const api = fakeApi("Zed");
  return Effect.gen(function* () {
    const q = defineQuery("rmUser", (_: AppState) => ({
      key: "1",
      fetch: Effect.flatMap(Api, (a) => a.fetchName),
    }));
    const m = defineMutation("rmRename", {
      query: q,
      run: (vars: { name: string }) => Effect.flatMap(Api, (a) => a.rename(vars.name)),
    });

    const store = yield* makeStore({
      initialState,
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          yield* q.process(ctx);
          yield* m.process(ctx);
        }),
    });
    yield* letProcessSubscribe;
    yield* settle(() => q.select(store.handle.getState())?.data === "Zed");

    store.handle.dispatch(m.makeAction({ name: "Ada" }));

    // The run wrote through the fake, and the refetch read it back.
    yield* settle(() => q.select(store.handle.getState())?.data === "Ada");
    assertEquals(api.server.name, "Ada");
    assertEquals(m.select(store.handle.getState()).status, "success");
  }).pipe(Effect.scoped, Effect.provide(api.layer), Effect.runPromise);
});

Deno.test("requirements: entries of one query may require different services", () =>
  Effect.gen(function* () {
    const q = defineQuery("rxMixed", (_: AppState) => [
      { key: "api", fetch: Effect.flatMap(Api, (a) => a.fetchName) },
      { key: "cache", fetch: Effect.flatMap(Cache, (c) => c.read) },
    ]);

    const store = yield* makeStore({ initialState, reduce, process: q.process });
    yield* letProcessSubscribe;

    yield* settle(() => q.selectByKey(store.handle.getState(), "cache")?.status === "success");
    yield* settle(() => q.selectByKey(store.handle.getState(), "api")?.status === "success");
    assertEquals(q.selectByKey(store.handle.getState(), "api")?.data, "from api");
    assertEquals(q.selectByKey(store.handle.getState(), "cache")?.data, "from cache");
  }).pipe(
    Effect.scoped,
    Effect.provide(fakeApi("from api").layer),
    Effect.provide(Layer.succeed(Cache, { read: Effect.succeed("from cache") })),
    Effect.runPromise,
  ));

// ---------------------------------------------------------------------------
// Runtime: a fetch or run that needs a Scope gets its own
// ---------------------------------------------------------------------------

Deno.test("requirements: a fetch's scoped resource is released when the fetch ends", () =>
  Effect.gen(function* () {
    const log: string[] = [];
    const q = defineQuery("rsUser", (_: AppState) => ({
      key: "1",
      fetch: Effect.as(resource(log, "fetch"), "Ada"),
    }));

    const store = yield* makeStore({ initialState, reduce, process: q.process });
    yield* letProcessSubscribe;
    yield* settle(() => q.select(store.handle.getState())?.status === "success");

    // Released while the store is still open — not held in the store's scope.
    yield* settle(() => log.length === 2);
    assertEquals(log, ["acquire fetch", "release fetch"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("requirements: a run's scoped resource is released when the run ends", () =>
  Effect.gen(function* () {
    const log: string[] = [];
    const m = defineMutation("rsPing", { run: (_: null) => resource(log, "run") });

    const store = yield* makeStore({ initialState, reduce, process: m.process<QueriesAction> });
    yield* letProcessSubscribe;

    store.handle.dispatch(m.makeAction(null));
    yield* settle(() => m.select(store.handle.getState()).status === "success");

    yield* settle(() => log.length === 2);
    assertEquals(log, ["acquire run", "release run"]);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// Types: what a definition requires
// ---------------------------------------------------------------------------

type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
const assertType = <_T extends true>(): void => {};

/** What a definition's process requires beyond the Scope the store gives it. */
type RequirementsOf<D extends { readonly process: (...args: never[]) => unknown }> = Exclude<
  Effect.Services<ReturnType<D["process"]>>,
  Scope.Scope
>;

const viaApi = Effect.flatMap(Api, (a) => a.fetchName);
const viaCache = Effect.flatMap(Cache, (c) => c.read);

// Compile-time only: the body is type-checked and never run, so nothing here
// reaches the query registry.
const _types = () => {
  // A fetch's requirement becomes the definition's.
  const single = defineQuery("t1", (_: AppState) => ({ key: "k", fetch: viaApi }));
  assertType<Equals<RequirementsOf<typeof single>, Api>>();

  // …and the store's: it cannot be run without providing the service.
  const store = makeStore({ initialState, reduce, process: single.process });
  assertType<Equals<Effect.Services<typeof store>, Api | Scope.Scope>>();

  // Entries that require different services union, across branches and arrays.
  const branched = defineQuery("t2", (s: AppState) =>
    s.queries.overlays.length > 0 ? { key: "a", fetch: viaApi } : { key: "b", fetch: viaCache },
  );
  assertType<Equals<RequirementsOf<typeof branched>, Api | Cache>>();
  const listed = defineQuery("t3", (_: AppState) => [
    { key: "a", fetch: viaApi },
    { key: "b", fetch: viaCache },
  ]);
  assertType<Equals<RequirementsOf<typeof listed>, Api | Cache>>();
  // Data types stay inferred alongside.
  assertType<Equals<ReturnType<typeof single.select>, ReturnType<typeof branched.select>>>();

  // A fetch that requires nothing leaves the definition requiring nothing.
  const plain = defineQuery("t4", (_: AppState) => ({ key: "k", fetch: Effect.succeed(1) }));
  assertType<Equals<RequirementsOf<typeof plain>, never>>();
  const explicit = defineQuery<number, AppState>("t5", () => ({
    key: "k",
    fetch: Effect.succeed(1),
  }));
  assertType<Equals<RequirementsOf<typeof explicit>, never>>();

  // Fully explicit: the entry type carries the requirements.
  const spelled = defineQuery<string, AppState, QueryEntry<string, Api>>("t5b", () => ({
    key: "k",
    fetch: viaApi,
  }));
  assertType<Equals<RequirementsOf<typeof spelled>, Api>>();

  // Explicit `<T, S>` alone cannot — a loud error, not a silent drop.
  // @ts-expect-error Api is not provided; annotate derive's parameter instead
  defineQuery<string, AppState>("t6", () => ({ key: "k", fetch: viaApi }));

  // Scope is not a requirement: each fetch and run gets its own.
  const scopedQuery = defineQuery("t7", (_: AppState) => ({
    key: "k",
    fetch: Effect.acquireRelease(Effect.succeed(1), () => Effect.void),
  }));
  assertType<Equals<RequirementsOf<typeof scopedQuery>, never>>();
  const scopedMutation = defineMutation("t8", {
    run: (_: null) => Effect.acquireRelease(viaApi, () => Effect.void),
  });
  assertType<Equals<RequirementsOf<typeof scopedMutation>, Api>>();

  // A mutation requires what its run requires — not what its target's fetch does.
  const cached = defineQuery("t9", (_: AppState) => ({ key: "k", fetch: viaCache }));
  const viaRun = defineMutation("t10", {
    query: cached,
    run: (_: { name: string }) => viaApi,
    optimistic: (data, vars) => data + vars.name,
  });
  assertType<Equals<RequirementsOf<typeof viaRun>, Api>>();
  const keyed = defineMutation("t11", {
    query: listed,
    key: (vars: { key: string }) => vars.key,
    run: () => Effect.void,
  });
  assertType<Equals<RequirementsOf<typeof keyed>, never>>();

  // Overlay targets and the React hook take definitions whatever they require.
  defineMutation("t12", {
    run: (_: { name: string }) => Effect.void,
    optimistic: [
      onQuery(cached, (data, vars: { name: string }) => data + vars.name),
      onQueryKey(
        listed,
        () => "a",
        (data, vars: { name: string }) => data + vars.name,
      ),
    ],
  });
  const handle = null as unknown as StoreHandle<AppState, QueriesAction>;
  useMutation(handle, viaRun);
};
