/// <reference lib="deno.ns" />

/**
 * Time travel × katha/query: what happens to the query cache, the reconciler
 * and mutations when the debugger travels, skips and imports. See
 * docs/devtools-query-timetravel.md for the write-up; each test there is named
 * after a case. Tests named "currently: …" pin behaviour we believe is wrong.
 */

import { assert, assertEquals } from "@std/assert";
import { Deferred, Effect } from "effect";
import {
  type DevtoolsHandle,
  liveState,
  makeDevtools,
  type Session,
  toSession,
  visibleState,
} from "../src/devtools.ts";
import { combineReducers, makeStore } from "../src/index.ts";
import {
  defineMutation,
  defineQuery,
  initialQueriesState,
  type QueriesAction,
  type QueriesState,
  queriesReducer,
} from "../src/query.ts";
import type { Action } from "../src/types.ts";
import { captureLogs, settle } from "./test-helpers.ts";

// ---------------------------------------------------------------------------
// App under debug: a nav slice choosing a user, a user query, a rename mutation
// ---------------------------------------------------------------------------

type User = { readonly name: string };
type Nav = { readonly userId: string | null; readonly tick: number };
type AppState = { readonly nav: Nav; readonly queries: QueriesState };
type NavAction = { readonly id: "nav/select"; readonly data: string } | { readonly id: "nav/tick" };
type AppAction = NavAction | QueriesAction;

const navReducer = (s: Nav, a: NavAction): Nav | undefined => {
  switch (a.id) {
    case "nav/select":
      return { ...s, userId: a.data };
    case "nav/tick":
      return { ...s, tick: s.tick + 1 };
  }
};

const reduce = combineReducers({ nav: navReducer, queries: queriesReducer });
const initialState: AppState = { nav: { userId: null, tick: 0 }, queries: initialQueriesState };

/** A fake server whose responses the test releases by hand. */
const makeServer = () => {
  const calls: string[] = [];
  const interrupted: string[] = [];
  const pending: { key: string; done: Deferred.Deferred<User, string> }[] = [];
  const writes: string[] = [];
  const pendingWrites: Deferred.Deferred<void>[] = [];
  const fetch = (key: string) =>
    Effect.gen(function* () {
      calls.push(key);
      const done = yield* Deferred.make<User, string>();
      pending.push({ key, done });
      return yield* Deferred.await(done);
    }).pipe(Effect.onInterrupt(() => Effect.sync(() => interrupted.push(key))));
  const write = (name: string) =>
    Effect.gen(function* () {
      writes.push(name);
      const done = yield* Deferred.make<void>();
      pendingWrites.push(done);
      yield* Deferred.await(done);
    });
  /** Answer the oldest pending fetch for `key`. */
  const respond = (key: string, result: User | { error: string }) =>
    Effect.gen(function* () {
      const i = pending.findIndex((p) => p.key === key);
      assert(i >= 0, `no pending fetch for ${key}`);
      const [{ done }] = pending.splice(i, 1);
      if ("error" in result) yield* Deferred.fail(done, result.error);
      else yield* Deferred.succeed(done, result);
    });
  const ack = Effect.gen(function* () {
    const done = pendingWrites.shift();
    assert(done, "no pending write");
    yield* Deferred.succeed(done, undefined);
  });
  return { calls, interrupted, pending, writes, fetch, write, respond, ack };
};

/** Let every fiber that can run, run. */
const quiet = Effect.yieldNow.pipe(Effect.repeat({ times: 100 }));

const setup = Effect.gen(function* () {
  const server = makeServer();
  const user = defineQuery("tt-user", (s: AppState) =>
    s.nav.userId === null ? null : { key: s.nav.userId, fetch: server.fetch(s.nav.userId) },
  );
  const rename = defineMutation("tt-rename", {
    query: user,
    optimistic: (_data: User, name: string) => ({ name }),
    run: (name: string) => server.write(name),
  });
  const devtools = makeDevtools();
  const store = yield* makeStore(
    devtools.instrument<AppState, AppAction, never>({
      initialState,
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          yield* user.process(ctx);
          yield* rename.process(ctx);
        }),
    }),
  );
  const dbg = devtools.handle;
  const app = store.handle;
  /** What a `useSelector(app, user.select)` would render now. */
  const shown = () => user.select(app.getState());
  /** The cache entry for `key` in the store's current (shown) state. */
  const shownKey = (key: string) => app.getState().queries.cache["tt-user"]?.[key];
  /** Seq of the last recorded step matching `pred`. */
  const seqOf = (pred: (a: AppAction) => boolean): number => {
    const step = dbg
      .getState()
      .steps.findLast((s) => s.kind === "action" && pred(s.action as AppAction));
    assert(step, "no such step");
    return step.seq;
  };
  const steps = () => dbg.getState().steps.length;
  const jump = (seq: number) =>
    Effect.gen(function* () {
      dbg.put({ id: "devtools/jumped", data: { seq } });
      yield* settle(() => app.getState() === visibleState(dbg.getState()));
      yield* quiet;
    });
  const goLive = Effect.gen(function* () {
    dbg.put({ id: "devtools/live" });
    yield* settle(() => app.getState() === liveState(dbg.getState()));
    yield* quiet;
  });
  return { server, user, rename, dbg, app, shown, shownKey, seqOf, steps, jump, goLive };
});

type Setup = Effect.Success<typeof setup>;

const is =
  (id: AppAction["id"], key?: string) =>
  (a: AppAction): boolean =>
    a.id === id && (key === undefined || ("data" in a && (a.data as { key?: string }).key === key));

const isSelect =
  (id: string) =>
  (a: AppAction): boolean =>
    a.id === "nav/select" && a.data === id;

/** Select user `id` and let its fetch land with `name`. */
const loadUser = (t: Setup, id: string, name: string) =>
  Effect.gen(function* () {
    t.app.put({ id: "nav/select", data: id });
    yield* settle(() => t.server.pending.some((p) => p.key === id));
    yield* t.server.respond(id, { name });
    yield* settle(() => t.shown()?.status === "success");
    yield* quiet;
  });

// ---------------------------------------------------------------------------
// 1. Jumping to before load, while loading, and to an error
// ---------------------------------------------------------------------------

Deno.test("1: jumping to before-load, loading and error states shows them and fetches nothing", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put({ id: "nav/select", data: "2" });
    yield* settle(() => t.server.pending.length === 1);
    yield* t.server.respond("2", { error: "boom" });
    yield* settle(() => t.shown()?.status === "error");
    t.app.put({ id: "nav/tick" }); // so the error is not the live step
    yield* settle(() => t.steps() === 7);
    assertEquals(t.server.calls, ["1", "2"]);

    // Before user 1 loaded: the query derives a key with no entry.
    yield* t.jump(t.seqOf(isSelect("1")));
    assertEquals(t.app.getState().nav.userId, "1");
    assertEquals(t.shown(), undefined);

    yield* t.jump(t.seqOf(is("katha/query/started", "1")));
    assertEquals(t.shown()?.status, "loading");
    assertEquals(t.shown()?.isFetching, true);

    yield* t.jump(t.seqOf(is("katha/query/error", "2")));
    assertEquals(t.shown()?.status, "error");
    assertEquals(t.shown()?.error, "boom");

    // Nothing refetched, retried or cancelled — not while travelling, not on going live.
    yield* t.goLive;
    assertEquals(t.server.calls, ["1", "2"]);
    assertEquals(t.server.interrupted, []);
    assertEquals(t.shown()?.status, "error");
  }).pipe(Effect.scoped, Effect.provide(captureLogs().layer), Effect.runPromise));

Deno.test("1: a subscribed UI sees each past entry as the cursor moves", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    const seen: (string | undefined)[] = [];
    const unsubscribe = t.app.subscribe((s) => seen.push(t.user.select(s)?.status));
    yield* t.jump(t.seqOf(is("nav/select")));
    yield* t.jump(t.seqOf(is("katha/query/started")));
    yield* t.goLive;
    unsubscribe();
    assertEquals(seen, ["success", undefined, "loading", "success"]);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 2. In-flight fetches landing while travelling
// ---------------------------------------------------------------------------

Deno.test("2: a fetch landing while travelling is recorded onto live history, shown on going live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.app.put({ id: "nav/select", data: "1" });
    yield* settle(() => t.server.pending.length === 1);
    yield* settle(() => t.steps() === 2);

    // Travel to the select step, before `started`: the in-flight fetch is not cancelled.
    yield* t.jump(t.seqOf(is("nav/select")));
    yield* t.server.respond("1", { name: "Ada" });
    yield* settle(() => t.steps() === 3);
    yield* quiet;
    assertEquals(t.server.interrupted, []);
    // Recorded, folded onto live history — but the store still shows the cursor.
    assertEquals(t.user.select(liveState(t.dbg.getState()) as AppState)?.data, { name: "Ada" });
    assertEquals(t.shown(), undefined);

    yield* t.goLive;
    assertEquals(t.shown()?.data, { name: "Ada" });
    assertEquals(t.shown()?.isFetching, false);
    // Released to the reconciler with the state it produced: no refetch.
    assertEquals(t.server.calls, ["1"]);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 3. Invalidation and mutations triggered while travelling
// ---------------------------------------------------------------------------

Deno.test("3: an invalidation put while travelling refetches only on going live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* t.jump(t.seqOf(is("katha/query/started")));

    t.app.put(t.user.makeInvalidateAction());
    yield* settle(() => t.steps() === 4);
    yield* quiet;
    // Held: the store still shows the cursor, the reconciler hasn't seen it.
    assertEquals(t.shown()?.status, "loading");
    assertEquals(t.server.calls, ["1"]);

    yield* t.goLive;
    yield* settle(() => t.server.calls.length === 2);
    assertEquals(t.shown()?.status, "loading");
    yield* t.server.respond("1", { name: "Ada 2" });
    yield* settle(() => t.shown()?.data?.name === "Ada 2");
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("currently: a mutation triggered while travelling does nothing visible, then runs on going live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put({ id: "nav/tick" });
    yield* settle(() => t.steps() === 4);
    yield* t.jump(t.seqOf(is("katha/query/success")));

    // The user clicks "rename" in the (still running) UI while viewing the past.
    t.app.put(t.rename.makeAction("Bob"));
    yield* settle(() => t.steps() === 5);
    yield* quiet;
    // No request, no optimistic overlay, no pending status: the click is swallowed…
    assertEquals(t.server.writes, []);
    assertEquals(t.rename.select(t.app.getState()).status, "idle");
    assertEquals(t.shown()?.data, { name: "Ada" });

    // …until going live, when the held run is released and the write goes out.
    yield* t.goLive;
    yield* settle(() => t.server.writes.length === 1);
    yield* settle(() => t.shown()?.data?.name === "Bob");
    assertEquals(t.rename.select(t.app.getState()).status, "pending");

    yield* t.server.ack;
    yield* settle(() => t.server.calls.length === 2); // success soft-invalidates: refetch
    yield* t.server.respond("1", { name: "Bob" });
    yield* settle(() => t.rename.select(t.app.getState()).status === "success");
    yield* settle(() => t.app.getState().queries.overlays.length === 0);
    assertEquals(t.shown()?.data, { name: "Bob" });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("3: a mutation's result landing while travelling settles on going live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put(t.rename.makeAction("Bob"));
    yield* settle(() => t.server.writes.length === 1);
    yield* settle(() => t.shown()?.data?.name === "Bob");

    yield* t.jump(t.seqOf(is("katha/query/success")));
    assertEquals(t.shown()?.data, { name: "Ada" }); // before the overlay existed
    yield* t.server.ack;
    yield* settle(() =>
      t.dbg
        .getState()
        .steps.some((s) => s.kind === "action" && s.action.id === "katha/mutation/success"),
    );
    yield* quiet;
    // The success soft-invalidates, but the reconciler is held: no refetch yet.
    assertEquals(t.server.calls, ["1"]);

    yield* t.goLive;
    yield* settle(() => t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Bob" });
    yield* settle(() => t.app.getState().queries.overlays.length === 0);
    assertEquals(t.shown()?.data, { name: "Bob" });
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 4. Timestamps and staleness
// ---------------------------------------------------------------------------

Deno.test("4: dataUpdatedAt is the time the response landed, even when released later", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.app.put({ id: "nav/select", data: "1" });
    yield* settle(() => t.server.pending.length === 1);
    yield* t.jump(t.seqOf(is("nav/select")));
    const before = Date.now();
    yield* t.server.respond("1", { name: "Ada" });
    yield* settle(() => t.steps() === 3);
    const after = Date.now();
    yield* Effect.sleep("20 millis");
    yield* t.goLive;
    const at = t.shown()?.dataUpdatedAt ?? 0;
    assert(at >= before && at <= after, `${at} not in [${before}, ${after}]`);

    // The timestamp is action data, so a refold (skip toggled twice) reproduces it.
    const select = t.seqOf(is("nav/select"));
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: select } });
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: select } });
    yield* settle(() => t.dbg.getState().skipped.length === 0);
    yield* quiet;
    assertEquals(t.shown()?.dataUpdatedAt, at);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("4: a past entry is never stale by age — staleness is the isStale flag alone", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put({ id: "nav/tick" });
    yield* settle(() => t.steps() === 4);
    yield* Effect.sleep("20 millis");
    yield* t.jump(t.seqOf(is("katha/query/success")));
    assertEquals(t.shown()?.isStale, false);
    yield* t.goLive;
    assertEquals(t.server.calls, ["1"]);
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 5. Which queries are wanted
// ---------------------------------------------------------------------------

Deno.test("5: a past state deriving another key shows it absent and fetches nothing, then or live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* loadUser(t, "2", "Bo");
    t.app.put({ id: "nav/select", data: "1" }); // cache hit: no fetch
    yield* settle(() => t.steps() === 7);
    yield* quiet;
    assertEquals(t.server.calls, ["1", "2"]);

    // At "select 2" the query derives key 2, which had no entry yet.
    yield* t.jump(t.seqOf(isSelect("2")));
    assertEquals(t.app.getState().nav.userId, "2");
    assertEquals(t.shown(), undefined);
    assertEquals(t.shownKey("1")?.data, { name: "Ada" });

    yield* t.goLive;
    assertEquals(t.server.calls, ["1", "2"]);
    assertEquals(t.shown()?.data, { name: "Ada" });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("5: a past state with a pending intent renders its overlay from the live registry", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put(t.rename.makeAction("Bob"));
    yield* settle(() => t.server.writes.length === 1);
    yield* t.server.ack;
    yield* settle(() => t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Bob" });
    yield* settle(() => t.app.getState().queries.overlays.length === 0);

    yield* t.jump(t.seqOf(is("katha/mutation/started")));
    // The cache at that step still holds Ada; the overlay function (registered
    // on the query, not in state) folds Bob over it.
    assertEquals(t.app.getState().queries.cache["tt-user"]?.["1"]?.data, { name: "Ada" });
    assertEquals(t.shown()?.data, { name: "Bob" });
    yield* t.goLive;
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 6. Skipping and importing
// ---------------------------------------------------------------------------

Deno.test("currently: skipping a query/success leaves the entry loading forever, with nothing fetching", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: t.seqOf(is("katha/query/success")) } });
    yield* settle(() => t.shown()?.status === "loading");
    yield* quiet;
    assertEquals(t.shown()?.isFetching, true);
    // The reconciler counts an existing, non-stale entry as fresh — it does
    // not know no fiber is behind this one.
    assertEquals(t.server.calls, ["1"]);
    assertEquals(t.server.pending.length, 0);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("6: skipping a query/started writes the success as stale, and the reconciler refetches", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: t.seqOf(is("katha/query/started")) } });
    // A success with no entry before it looks like it predates a hard invalidate.
    yield* settle(() => t.server.calls.length === 2);
    assertEquals(t.server.calls, ["1", "1"]);
    // The refetch's own actions are recorded live on top of the skip.
    yield* t.server.respond("1", { name: "Ada (refetched)" });
    yield* settle(() => t.shown()?.data?.name === "Ada (refetched)");
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("currently: committing at a loading step leaves the entry loading forever", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* t.jump(t.seqOf(is("katha/query/started")));
    t.dbg.put({ id: "devtools/committed" });
    yield* settle(() => t.dbg.getState().steps.length === 0);
    yield* quiet;
    assertEquals(t.shown()?.status, "loading");
    assertEquals(t.server.calls, ["1"]);
  }).pipe(Effect.scoped, Effect.runPromise));

/** A fresh instrumented app importing `session`. */
const importInto = (session: Session<unknown, Action>) =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* quiet;
    t.dbg.put({ id: "devtools/imported", data: session });
    yield* settle(() => t.dbg.getState().steps.length === session.steps.length);
    yield* settle(() => t.app.getState() === liveState(t.dbg.getState()));
    yield* quiet;
    return t;
  });

const exportFrom = (dbg: DevtoolsHandle) =>
  JSON.parse(JSON.stringify(toSession(dbg.getState()))) as Session<unknown, Action>;

Deno.test("6: importing a settled session fetches nothing", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    yield* loadUser(a, "1", "Ada");
    const t = yield* importInto(exportFrom(a.dbg));
    assertEquals(t.shown()?.data, { name: "Ada" });
    assertEquals(t.server.calls, []);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("currently: importing a session exported mid-fetch leaves the entry loading forever", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    a.app.put({ id: "nav/select", data: "1" });
    yield* settle(() => a.steps() === 2);
    const t = yield* importInto(exportFrom(a.dbg));
    assertEquals(t.shown()?.status, "loading");
    assertEquals(t.shown()?.isFetching, true);
    assertEquals(t.server.calls, []);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("currently: importing a session with a pending mutation strands its overlay and discards refetches", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    yield* loadUser(a, "1", "Ada");
    a.app.put(a.rename.makeAction("Bob"));
    yield* settle(() => a.server.writes.length === 1);
    yield* settle(() => a.steps() === 5);
    const t = yield* importInto(exportFrom(a.dbg));
    assertEquals(t.rename.select(t.app.getState()).status, "pending");
    assertEquals(t.shown()?.data, { name: "Bob" });
    assertEquals(t.server.writes, []); // nothing will ever settle the intent

    // A refetch is discarded as untrusted while the intent is open.
    t.app.put(t.user.makeInvalidateAction({ soft: true }));
    yield* settle(() => t.server.calls.length === 1);
    yield* t.server.respond("1", { name: "Server truth" });
    yield* settle(() => t.shown()?.isFetching === false);
    assertEquals(t.app.getState().queries.cache["tt-user"]?.["1"]?.data, { name: "Ada" });
    assertEquals(t.shown()?.data, { name: "Bob" });
  }).pipe(Effect.scoped, Effect.runPromise));

// ---------------------------------------------------------------------------
// 7. Export / import is serialisable
// ---------------------------------------------------------------------------

Deno.test("7: a session with a query cache and mutations survives a JSON round trip", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    yield* loadUser(a, "1", "Ada");
    a.app.put(a.rename.makeAction("Bob"));
    yield* settle(() => a.server.writes.length === 1);
    yield* a.server.ack;
    yield* settle(() => a.server.calls.length === 2);
    yield* a.server.respond("1", { name: "Bob" });
    yield* settle(() => a.rename.select(a.app.getState()).status === "success");
    yield* settle(() => a.app.getState().queries.overlays.length === 0);
    yield* quiet;

    const session = exportFrom(a.dbg);
    const t = yield* importInto(session);
    // Same state, up to the `undefined` fields JSON drops (`error`, …).
    assertEquals(JSON.stringify(t.app.getState()), JSON.stringify(a.app.getState()));
    assertEquals(t.shown()?.data, { name: "Bob" });
    assertEquals(t.server.calls, []);
    assertEquals(t.server.writes, []);
  }).pipe(Effect.scoped, Effect.runPromise));
