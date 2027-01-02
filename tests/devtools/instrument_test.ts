/// <reference lib="deno.ns" />

import { assert, assertEquals } from "@std/assert";
import { Context, Effect, Layer, ManagedRuntime, PubSub, Stream, SubscriptionRef } from "effect";
import { takeEvery } from "../../src/combinators.ts";
import { makeDebugger, visibleState, withTrigger } from "../../src/debugger.ts";
import { makeStore } from "../../src/makeStore.ts";
import { createStoreRef } from "../../src/ref.ts";
import type { Store, StoreContext } from "../../src/types.ts";
import {
  letProcessSubscribe,
  reduce,
  type State,
  settle,
  type TestAction,
} from "../test-helpers.ts";

const setup = <R>(process: Parameters<typeof makeStore<State, TestAction, R>>[0]["process"]) =>
  Effect.gen(function* () {
    const devtools = makeDebugger({ now: () => 0 });
    const store = yield* makeStore(
      devtools.instrument({ initialState: { count: 0 }, reduce, process }),
    );
    return { devtools, store, dbg: devtools.handle, app: store.handle };
  });

Deno.test("records handle puts and travels the store's state", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(() => Effect.void);
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 3);
    assertEquals(
      dbg.getState().steps.map((s) => s.kind === "action" && s.source),
      ["handle", "handle", "handle"],
    );

    dbg.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);

    // Held at the cursor: a new action is recorded but not shown.
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 4);
    assertEquals(app.getState(), { count: 1 });

    dbg.put({ id: "debugger/live" });
    yield* settle(() => app.getState().count === 4);
    assertEquals(visibleState(dbg.getState()), { count: 4 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("tags process puts and the trigger they ran under", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup((ctx) =>
      Effect.gen(function* () {
        const q = yield* PubSub.subscribe(ctx.transitions);
        yield* Effect.forkScoped(
          Effect.forever(
            Effect.gen(function* () {
              const { action } = yield* PubSub.take(q);
              if (action.id === "inc") yield* ctx.put({ id: "dec" }).pipe(withTrigger(action));
            }),
          ),
        );
      }),
    );
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 2);
    const [inc, dec] = dbg.getState().steps;
    assertEquals(inc.kind === "action" && inc.source, "handle");
    assertEquals(dec.kind === "action" && [dec.source, dec.cause], ["process", inc.seq]);
    assertEquals(app.getState(), { count: 0 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("a handler that puts and ends doesn't take the store back", () =>
  Effect.gen(function* () {
    // The handler's `ended` event can reach the debugger before its put is
    // recorded. The debugger must not then override the store with its
    // not-yet-current live state, taking the put back.
    const { dbg, app } = yield* setup((ctx) =>
      takeEvery<State, TestAction, "inc", never>(["inc"], (_a, c) => c.put({ id: "dec" }))(ctx),
    );
    yield* letProcessSubscribe;
    for (let i = 0; i < 20; i++) app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 40);
    yield* Effect.yieldNow.pipe(Effect.repeat({ times: 50 }));
    assertEquals(app.getState(), { count: 0 });
    assertEquals(visibleState(dbg.getState()), { count: 0 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("processes are held while travelling and catch up on going live", () =>
  Effect.gen(function* () {
    const seen: [string, number][] = [];
    const stateChanges: number[] = [];
    const { dbg, app } = yield* setup((ctx) =>
      Effect.gen(function* () {
        const q = yield* PubSub.subscribe(ctx.transitions);
        yield* Effect.forkScoped(
          Effect.forever(
            Effect.gen(function* () {
              const { action, state } = yield* PubSub.take(q);
              seen.push([action.id, state.count]);
            }),
          ),
        );
        yield* SubscriptionRef.changes(ctx.state).pipe(
          Stream.runForEach((s) => Effect.sync(() => stateChanges.push(s.count))),
          Effect.forkScoped,
        );
      }),
    );
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => seen.length === 2);

    dbg.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 3);
    yield* Effect.yieldNow.pipe(Effect.repeat({ times: 20 }));
    // Neither the override nor the held action reached the process.
    assertEquals(seen, [
      ["inc", 1],
      ["inc", 2],
    ]);
    assertEquals(stateChanges, [0, 1, 2]);

    dbg.put({ id: "debugger/live" });
    yield* settle(() => seen.length === 3);
    // Released with the state its fold produced, not the held one.
    assertEquals(seen[2], ["inc", 3]);
    yield* settle(() => stateChanges.at(-1) === 3);
  }).pipe(Effect.scoped, Effect.runPromise));

// --- What processes read --------------------------------------------------------

/** A store whose process hands its ctx out, for the test to read and put through. */
const withProcessCtx = Effect.gen(function* () {
  let pctx: StoreContext<State, TestAction> | undefined;
  const t = yield* setup((ctx) => Effect.sync(() => (pctx = ctx)));
  assert(pctx);
  return { ...t, pctx };
});

Deno.test("processes read their own writes while live", () =>
  Effect.gen(function* () {
    const { pctx } = yield* withProcessCtx;
    for (let i = 1; i <= 5; i++) {
      yield* pctx.put({ id: "inc" });
      assertEquals((yield* pctx.select()).count, i);
    }
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("while travelling, processes read the live state and their own puts, never the past", () =>
  Effect.gen(function* () {
    const { pctx, dbg, app } = yield* withProcessCtx;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 3);

    dbg.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);
    assertEquals((yield* pctx.select()).count, 3);

    yield* pctx.put({ id: "dec" }); // the process's own put: read back
    assertEquals((yield* pctx.select()).count, 2);
    app.put({ id: "inc" }); // the UI's: held from processes too
    yield* settle(() => dbg.getState().steps.length === 5);
    assertEquals((yield* pctx.select()).count, 2);
    assertEquals(app.getState().count, 1);

    dbg.put({ id: "debugger/live" });
    yield* settle(() => app.getState().count === 3);
    assertEquals((yield* pctx.select()).count, 3);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("committing at the cursor ends the hold", () =>
  Effect.gen(function* () {
    const { dbg, app, pctx } = yield* withProcessCtx;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 2);
    dbg.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);
    // The store already shows the committed state; only the hold changes.
    dbg.put({ id: "debugger/committed" });
    yield* settle(() => dbg.getState().steps.length === 0);
    app.put({ id: "inc" });
    yield* settle(() => app.getState().count === 2);
    assertEquals((yield* pctx.select()).count, 2);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("one action object put while held and again live is held only once", () =>
  Effect.gen(function* () {
    const seen: number[] = [];
    const { dbg, app } = yield* setup((ctx) =>
      Effect.gen(function* () {
        const q = yield* PubSub.subscribe(ctx.transitions);
        yield* Effect.forkScoped(
          Effect.forever(
            Effect.gen(function* () {
              const { state } = yield* PubSub.take(q);
              seen.push(state.count);
            }),
          ),
        );
      }),
    );
    const inc: TestAction = { id: "inc" };
    app.put(inc);
    app.put(inc);
    yield* settle(() => seen.length === 2);
    dbg.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);
    app.put(inc);
    yield* settle(() => dbg.getState().steps.length === 3);
    dbg.put({ id: "debugger/live" });
    yield* settle(() => seen.length === 3);
    app.put(inc);
    yield* settle(() => seen.length === 4);
    assertEquals(seen, [1, 2, 3, 4]);
    assertEquals(app.getState().count, 4);
  }).pipe(Effect.scoped, Effect.runPromise));

// --- Attaching through a layer ------------------------------------------------

class CounterStore extends Context.Service<CounterStore, Store<State, TestAction>>()(
  "CounterStore",
) {}

/** The app's own store layer: it knows nothing about devtools. */
const CounterStoreLive = Layer.effect(
  CounterStore,
  makeStore({ initialState: { count: 0 } as State, reduce, process: () => Effect.void }),
);

const waitFor = async (predicate: () => boolean) => {
  for (let i = 0; i < 200 && !predicate(); i++) await new Promise((r) => setTimeout(r, 0));
};

for (const enabled of [true, false]) {
  Deno.test(`ManagedRuntime boot with devtools ${enabled ? "provided" : "left out"}`, async () => {
    const warn = console.warn;
    const warnings: unknown[] = [];
    console.warn = (...args) => warnings.push(args);
    const devtools = enabled ? makeDebugger() : undefined;
    const runtime = ManagedRuntime.make(
      devtools ? Layer.provide(CounterStoreLive, devtools.layer) : CounterStoreLive,
    );
    try {
      const { ref, attach } = createStoreRef<State, TestAction>({ count: 0 });
      attach(await runtime.runPromise(CounterStore));
      ref.put({ id: "inc" });
      await waitFor(() => ref.getState().count === 1);
      assertEquals(ref.getState(), { count: 1 });
      if (devtools) {
        await waitFor(() => devtools.handle.getState().steps.length === 1);
        assertEquals(devtools.handle.getState().steps.length, 1);
      }
      // The debugger's own store, built under the same layer, is not
      // instrumented in turn.
      assertEquals(warnings, []);
    } finally {
      console.warn = warn;
      await runtime.dispose();
    }
  });
}

Deno.test("playback steps the store from the first step to live, then stops", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(() => Effect.void);
    for (let i = 0; i < 4; i++) app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 4);
    const seen: number[] = [];
    app.subscribe((s) => seen.push(s.count));

    dbg.put({ id: "debugger/speedSet", data: { ms: 50 } });
    dbg.put({ id: "debugger/playStarted" });
    yield* settle(() => dbg.getState().playing);
    yield* settle(() => !dbg.getState().playing);
    assertEquals(dbg.getState().cursor, null);
    // It replayed from the first step up to live.
    assert(seen.includes(1) && seen.at(-1) === 4, `seen ${seen}`);
    // Playback's own runs are not the app's: the process monitor stays empty.
    assertEquals(dbg.getState().handlers, {});
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("playback halts on stop and on a hand move; speed applies on the next tick", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(() => Effect.void);
    for (let i = 0; i < 8; i++) app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 8);
    const cursor = () => dbg.getState().cursor;
    const holds = Effect.gen(function* () {
      const at = cursor();
      yield* Effect.sleep(200);
      assertEquals(cursor(), at);
      assert(at !== null, "stopped before live");
    });
    dbg.put({ id: "debugger/speedSet", data: { ms: 50 } });

    dbg.put({ id: "debugger/playStarted" });
    yield* settle(() => cursor() === 2);
    dbg.put({ id: "debugger/playStopped" });
    yield* settle(() => !dbg.getState().playing);
    yield* holds;

    // Resuming continues from the cursor; stepping back by hand stops it.
    dbg.put({ id: "debugger/playStarted" });
    yield* settle(() => cursor() === 3);
    dbg.put({ id: "debugger/stepped", data: { by: -1 } });
    yield* settle(() => !dbg.getState().playing);
    assertEquals(cursor(), 2);
    yield* holds;

    // Slowed mid-playback: the tick already waiting keeps its speed, then it slows.
    dbg.put({ id: "debugger/playStarted" });
    yield* settle(() => cursor() === 3);
    dbg.put({ id: "debugger/speedSet", data: { ms: 10_000 } });
    yield* Effect.sleep(250);
    assertEquals(cursor(), 4);
    assert(dbg.getState().playing);
    dbg.put({ id: "debugger/playStopped" });
  }).pipe(Effect.scoped, Effect.runPromise));
