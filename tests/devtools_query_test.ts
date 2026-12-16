/// <reference lib="deno.ns" />

/**
 * Time travel × katha/query: what happens to the query cache, the reconciler
 * and mutations when the debugger travels, skips and imports. See
 * docs/devtools-query-timetravel.md for the write-up; each test there is named
 * after a case. Tests named "currently: …" pin behaviour we believe is wrong
 * and have not fixed yet.
 */

import { assert, assertEquals } from "@std/assert";
import { Deferred, Effect } from "effect";
import {
  type DevtoolsHandle,
  handlerRuns,
  handlersOf,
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
  makeRestoredState,
  type QueriesAction,
  type QueriesState,
  queriesReducer,
  RESTORED_INTERRUPTED,
} from "../src/query.ts";
import { CurrentTrigger } from "../src/trace.ts";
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
      restore: makeRestoredState,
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

Deno.test("6: skipping a query/success refetches the entry it leaves loading", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: t.seqOf(is("katha/query/success")) } });
    // The entry says it is fetching, but no fiber of the reconciler's is: an
    // orphan, so it fetches — once.
    yield* settle(() => t.server.calls.length === 2);
    yield* quiet;
    assertEquals(t.server.calls, ["1", "1"]);
    assertEquals(t.shown()?.status, "loading");
    yield* t.server.respond("1", { name: "Ada (refetched)" });
    yield* settle(() => t.shown()?.data?.name === "Ada (refetched)");
    yield* quiet;
    assertEquals(t.shown()?.isFetching, false);
    assertEquals(t.server.calls.length, 2);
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

Deno.test("6: committing at a loading step restores the entry stale and refetches it", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* t.jump(t.seqOf(is("katha/query/started")));
    t.dbg.put({ id: "devtools/committed" });
    // The commit is restored in a step of its own: no longer fetching, stale.
    yield* settle(() => t.server.calls.length === 2);
    const [restored] = t.dbg.getState().steps;
    assertEquals(restored.kind === "set" && restored.label, "restored");
    assertEquals(t.dbg.getState().cursor, null);
    yield* t.server.respond("1", { name: "Ada 2" });
    yield* settle(() => t.shown()?.data?.name === "Ada 2");
    yield* quiet;
    assertEquals(t.server.calls, ["1", "1"]);
  }).pipe(Effect.scoped, Effect.runPromise));

/** A fresh instrumented app importing `session`. */
const importInto = (session: Session<unknown, Action>) =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* quiet;
    t.dbg.put({ id: "devtools/imported", data: session });
    // The session's steps, then possibly a "restored" step and what the app
    // does about it.
    yield* settle(() => t.dbg.getState().steps[0]?.seq === session.steps[0]?.seq);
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

Deno.test("6: importing a session exported mid-fetch fetches the loading entry", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    a.app.put({ id: "nav/select", data: "1" });
    yield* settle(() => a.steps() === 2);
    const t = yield* importInto(exportFrom(a.dbg));
    yield* settle(() => t.server.calls.length === 1);
    assertEquals(t.shown()?.status, "loading");
    yield* t.server.respond("1", { name: "Ada" });
    yield* settle(() => t.shown()?.data?.name === "Ada");
    yield* quiet;
    assertEquals(t.server.calls, ["1"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("6: importing a session with a pending mutation drops its overlay and refetches truth", () =>
  Effect.gen(function* () {
    const a = yield* setup;
    yield* loadUser(a, "1", "Ada");
    a.app.put(a.rename.makeAction("Bob"));
    yield* settle(() => a.server.writes.length === 1);
    yield* settle(() => a.steps() === 5);
    const t = yield* importInto(exportFrom(a.dbg));
    // No handler will settle the intent, so the restore ends it as an error
    // would: overlay dropped, run errored, its target stale and refetched.
    const run = t.rename.select(t.app.getState());
    assertEquals(run.status === "error" && run.error, RESTORED_INTERRUPTED);
    assertEquals(t.app.getState().queries.overlays, []);
    assertEquals(t.server.writes, []);
    assert(t.dbg.getState().steps.some((s) => s.kind === "set" && s.label === "restored"));

    // The refetch is trusted: no intent is open on the entry.
    yield* settle(() => t.server.calls.length === 1);
    yield* t.server.respond("1", { name: "Server truth" });
    yield* settle(() => t.shown()?.data?.name === "Server truth");
    assertEquals(t.app.getState().queries.cache["tt-user"]?.["1"]?.data, { name: "Server truth" });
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

// ---------------------------------------------------------------------------
// Sweep: no double fetch under the debugger
// ---------------------------------------------------------------------------
//
// The reconciler refetches an entry marked fetching with no fiber behind it,
// so it must read its own writes: a fetch puts its result, then leaves
// `inflight`. If the debugger made `select` lag, a reconcile in between would
// see "fetching, no fiber" and fetch again. Sweep where the reconcile lands.

Deno.test("sweep: state churn around a fetch landing never fetches twice", () =>
  Effect.gen(function* () {
    for (let offset = 0; offset < 30; offset++) {
      yield* Effect.scoped(
        Effect.gen(function* () {
          const t = yield* setup;
          t.app.put({ id: "nav/select", data: "1" });
          yield* settle(() => t.server.pending.length === 1);
          for (let i = 0; i < offset; i++) {
            t.app.put({ id: "nav/tick" });
            yield* Effect.yieldNow;
          }
          yield* t.server.respond("1", { name: "Ada" });
          for (let i = 0; i < 30; i++) {
            t.app.put({ id: "nav/tick" });
            if (i % (offset + 1) === 0) yield* Effect.yieldNow;
          }
          yield* settle(() => t.shown()?.status === "success");
          yield* quiet;
          assertEquals(t.server.calls, ["1"], `offset ${offset}`);
        }),
      );
    }
  }).pipe(Effect.runPromise));

Deno.test("sweep: travelling around a fetch landing never fetches twice", () =>
  Effect.gen(function* () {
    for (let offset = 0; offset < 30; offset++) {
      yield* Effect.scoped(
        Effect.gen(function* () {
          const t = yield* setup;
          t.app.put({ id: "nav/select", data: "1" });
          yield* settle(() => t.server.pending.length === 1);
          yield* settle(() => t.steps() === 2);
          const respond = t.server.respond("1", { name: "Ada" });
          // Jump to before `started` some yields before or after the response.
          t.app.put({ id: "nav/tick" });
          if (offset % 2 === 0) yield* respond;
          for (let i = 0; i < offset >> 1; i++) yield* Effect.yieldNow;
          t.dbg.put({ id: "devtools/jumped", data: { seq: t.seqOf(is("nav/select")) } });
          for (let i = 0; i < offset >> 1; i++) yield* Effect.yieldNow;
          if (offset % 2 === 1) yield* respond;
          yield* quiet;
          yield* t.goLive;
          yield* settle(() => t.shown()?.status === "success");
          yield* quiet;
          assertEquals(t.server.calls, ["1"], `offset ${offset}`);
        }),
      );
    }
  }).pipe(Effect.runPromise));

// ---------------------------------------------------------------------------
// 8. Causes and handler runs (recommendation 5)
// ---------------------------------------------------------------------------

/** The last recorded step matching `pred`. */
const stepWhere = (t: Setup, pred: (a: AppAction) => boolean) => {
  const step = t.dbg
    .getState()
    .steps.findLast((s) => s.kind === "action" && pred(s.action as AppAction));
  assert(step?.kind === "action", "no such step");
  return step;
};

/** The runs of `kind`, oldest first, as [trigger id, label, status]. */
const runsOf = (t: Setup, kind: "query" | "mutation") =>
  handlerRuns(t.dbg.getState())
    .filter((r) => r.kind === kind)
    .map((r) => [r.trigger.id, r.label, r.status]);

Deno.test("8: a fetch's started and success link to the action that changed what the query wants", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* settle(() => t.steps() === 3);
    const select = stepWhere(t, isSelect("1"));
    assertEquals(stepWhere(t, is("katha/query/started", "1")).cause, select.seq);
    assertEquals(stepWhere(t, is("katha/query/success", "1")).cause, select.seq);
    // The fetch is a handler run the select triggered.
    yield* settle(() => runsOf(t, "query")[0]?.[2] === "completed");
    assertEquals(runsOf(t, "query"), [["nav/select", "tt-user:1", "completed"]]);
    assertEquals(
      handlersOf(t.dbg.getState(), select.seq).map((r) => r.kind),
      ["query"],
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: a failed fetch is a failed run, its error linked to the cause", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.app.put({ id: "nav/select", data: "2" });
    yield* settle(() => t.server.pending.length === 1);
    yield* t.server.respond("2", { error: "boom" });
    yield* settle(() => t.steps() === 3);
    yield* settle(() => runsOf(t, "query")[0]?.[2] === "failed");
    assertEquals(stepWhere(t, is("katha/query/error", "2")).cause, stepWhere(t, isSelect("2")).seq);
  }).pipe(Effect.scoped, Effect.provide(captureLogs().layer), Effect.runPromise));

Deno.test("8: the refetch after a mutation links to its success; the run is a mutation run", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.app.put(t.rename.makeAction("Bob"));
    yield* settle(() => t.server.writes.length === 1);
    yield* settle(() => runsOf(t, "mutation").length === 1);
    assertEquals(runsOf(t, "mutation"), [["katha/mutation/run", "tt-rename", "running"]]);

    yield* t.server.ack;
    yield* settle(() => t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Bob" });
    yield* settle(() => t.app.getState().queries.overlays.length === 0);
    yield* settle(() => t.steps() === 8);

    const run = stepWhere(t, is("katha/mutation/run"));
    const success = stepWhere(t, is("katha/mutation/success"));
    assertEquals(stepWhere(t, is("katha/mutation/started")).cause, run.seq);
    assertEquals(success.cause, run.seq);
    assertEquals(stepWhere(t, is("katha/query/started", "1")).cause, success.seq);
    assertEquals(stepWhere(t, is("katha/query/success", "1")).cause, success.seq);
    yield* settle(() => runsOf(t, "query")[1]?.[2] === "completed");
    assertEquals(runsOf(t, "mutation"), [["katha/mutation/run", "tt-rename", "completed"]]);
    assertEquals(runsOf(t, "query"), [
      ["nav/select", "tt-user:1", "completed"],
      ["katha/mutation/success", "tt-user:1", "completed"],
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: a fetch the reconciler interrupts is an interrupted run; the refetch links to the invalidation", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.app.put({ id: "nav/select", data: "1" });
    yield* settle(() => t.server.pending.length === 1);
    // Hard-invalidated mid-flight: the reconciler interrupts and refetches.
    t.app.put(t.user.makeInvalidateAction());
    yield* settle(() => t.server.interrupted.length === 1 && t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Ada" }); // the interrupted fetch's: nobody waits
    yield* t.server.respond("1", { name: "Ada" });
    yield* settle(() => t.shown()?.status === "success");
    yield* settle(() => runsOf(t, "query")[1]?.[2] === "completed");
    assertEquals(runsOf(t, "query"), [
      ["nav/select", "tt-user:1", "interrupted"],
      ["katha/query/invalidate", "tt-user:1", "completed"],
    ]);
    const invalidate = stepWhere(t, is("katha/query/invalidate"));
    assertEquals(stepWhere(t, is("katha/query/success", "1")).cause, invalidate.seq);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: an invalidation held while travelling still causes the refetch on going live", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    yield* t.jump(t.seqOf(is("katha/query/started")));
    t.app.put(t.user.makeInvalidateAction());
    yield* settle(() => t.steps() === 4);
    yield* t.goLive;
    yield* settle(() => t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Ada 2" });
    yield* settle(() => t.shown()?.data?.name === "Ada 2");
    yield* settle(() => t.steps() === 6);
    const invalidate = stepWhere(t, is("katha/query/invalidate"));
    assertEquals(stepWhere(t, is("katha/query/started", "1")).cause, invalidate.seq);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: a recovery fetch the debugger caused (skip, commit) has no cause and runs on its started", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    yield* loadUser(t, "1", "Ada");
    t.dbg.put({ id: "devtools/skipToggled", data: { seq: t.seqOf(is("katha/query/success")) } });
    yield* settle(() => t.server.calls.length === 2);
    yield* t.server.respond("1", { name: "Ada 2" });
    yield* settle(() => t.shown()?.data?.name === "Ada 2");
    yield* settle(() => t.steps() === 5);
    // No action produced the skipped state, so the refetch has no cause.
    const started = stepWhere(t, is("katha/query/started", "1"));
    assertEquals(started.cause, undefined);
    assertEquals(stepWhere(t, is("katha/query/success", "1")).cause, undefined);
    yield* settle(() => runsOf(t, "query")[1]?.[2] === "completed");
    assertEquals(runsOf(t, "query")[1], ["katha/query/started", "tt-user:1", "completed"]);
    assertEquals(handlerRuns(t.dbg.getState())[1].triggerSeq, started.seq);

    // Commit at a loading step: restored, then refetched, also without a cause.
    yield* t.jump(t.seqOf(is("katha/query/started")));
    t.dbg.put({ id: "devtools/committed" });
    yield* settle(() => t.server.calls.length === 3);
    yield* t.server.respond("1", { name: "Ada 3" });
    yield* settle(() => t.shown()?.data?.name === "Ada 3");
    yield* settle(() => stepWhere(t, is("katha/query/success", "1")).action !== undefined);
    assertEquals(stepWhere(t, is("katha/query/started", "1")).cause, undefined);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: a leading mutation's dropped trigger is a dropped run", () =>
  Effect.gen(function* () {
    const server = makeServer();
    const user = defineQuery("tt-lead-user", (s: AppState) =>
      s.nav.userId === null ? null : { key: s.nav.userId, fetch: server.fetch(s.nav.userId) },
    );
    const save = defineMutation("tt-lead-save", {
      query: user,
      concurrency: "leading",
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
            yield* save.process(ctx);
          }),
      }),
    );
    const runs = () =>
      handlerRuns(devtools.handle.getState()).map((r) => [r.kind, r.label, r.status]);
    yield* quiet;
    store.handle.put(save.makeAction("a"));
    yield* settle(() => server.writes.length === 1);
    store.handle.put(save.makeAction("b")); // busy: dropped
    yield* settle(() => runs().length === 2);
    yield* server.ack;
    yield* settle(() => runs()[0]?.[2] === "completed");
    assertEquals(runs(), [
      ["mutation", "tt-lead-save", "completed"],
      ["mutation", "tt-lead-save", "dropped"],
    ]);
    assertEquals(server.writes, ["a"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("8: without a debugger, fetches and mutation runs carry no trigger", () =>
  Effect.gen(function* () {
    // What a fetch and a mutation run see of CurrentTrigger: nothing is
    // provided when no tracer is installed.
    const seen: (Action | undefined)[] = [];
    const peek = CurrentTrigger.pipe(Effect.tap((a) => Effect.sync(() => seen.push(a))));
    const user = defineQuery("tt-plain-user", (s: AppState) =>
      s.nav.userId === null ? null : { key: s.nav.userId, fetch: Effect.as(peek, { name: "Ada" }) },
    );
    const save = defineMutation("tt-plain-save", {
      query: user,
      run: (_name: string) => Effect.asVoid(peek),
    });
    const store = yield* makeStore<AppState, AppAction, never>({
      initialState,
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          yield* user.process(ctx);
          yield* save.process(ctx);
        }),
    });
    yield* quiet;
    store.handle.put({ id: "nav/select", data: "1" });
    yield* settle(() => user.select(store.handle.getState())?.status === "success");
    store.handle.put(save.makeAction("Bob"));
    yield* settle(() => save.select(store.handle.getState()).status === "success");
    yield* quiet;
    // The fetch, the mutation, and the refetch its success caused.
    assertEquals(seen, [undefined, undefined, undefined]);
  }).pipe(Effect.scoped, Effect.runPromise));
