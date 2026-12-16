/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import { Context, Effect, Layer, ManagedRuntime, PubSub, Stream, SubscriptionRef } from "effect";
import { makeDevtools, visibleState, withTrigger } from "../src/devtools.ts";
import { makeStore } from "../src/makeStore.ts";
import { createStoreRef } from "../src/ref.ts";
import type { Store } from "../src/types.ts";
import { reduce, type State, settle, type TestAction } from "./test-helpers.ts";

const setup = <R>(process: Parameters<typeof makeStore<State, TestAction, R>>[0]["process"]) =>
  Effect.gen(function* () {
    const devtools = makeDevtools({ now: () => 0 });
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

    dbg.put({ id: "devtools/jumped", data: { seq: 1 } });
    yield* settle(() => app.getState().count === 1);

    // Held at the cursor: a new action is recorded but not shown.
    app.put({ id: "inc" });
    yield* settle(() => dbg.getState().steps.length === 4);
    assertEquals(app.getState(), { count: 1 });

    dbg.put({ id: "devtools/live" });
    yield* settle(() => app.getState().count === 4);

    dbg.put({ id: "devtools/skipToggled", data: { seq: 2 } });
    yield* settle(() => app.getState().count === 3);
    assertEquals(visibleState(dbg.getState()), { count: 3 });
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

Deno.test("a hand-edited state reaches the store", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(() => Effect.void);
    dbg.put({ id: "devtools/stateSet", data: { state: { count: 42 }, label: "edit", at: 0 } });
    yield* settle(() => app.getState().count === 42);
    app.put({ id: "inc" });
    yield* settle(() => app.getState().count === 43);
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

    dbg.put({ id: "devtools/jumped", data: { seq: 1 } });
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

    dbg.put({ id: "devtools/live" });
    yield* settle(() => seen.length === 3);
    // Released with the state its fold produced, not the held one.
    assertEquals(seen[2], ["inc", 3]);
    yield* settle(() => stateChanges.at(-1) === 3);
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
    const devtools = enabled ? makeDevtools() : undefined;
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
