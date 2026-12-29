/// <reference lib="deno.ns" />

import { assertEquals, assertStrictEquals } from "@std/assert";
import { Effect, PubSub } from "effect";
import { makeStore } from "../src/makeStore.ts";
import type { StoreContext } from "../src/types.ts";
import { noop, reduce, type State, settle, type TestAction } from "./test-helpers.ts";

Deno.test("initial state is accessible via handle.getState", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    assertEquals(store.handle.getState(), { count: 0 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("handle.dispatch queues an action and reduces state", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 1);
    assertEquals(store.handle.getState(), { count: 1 });

    store.handle.dispatch({ id: "dec" });
    yield* settle(() => store.handle.getState().count === 0);
    assertEquals(store.handle.getState(), { count: 0 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("handle.subscribe fires on state change", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    const observed: State[] = [];
    store.handle.subscribe((s) => observed.push(s));

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => observed.length >= 2);

    // First call is the initial state (subscribe fires immediately), second is after inc
    assertEquals(observed, [{ count: 0 }, { count: 1 }]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("handle.subscribe unsubscribe stops notifications", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    const observed: State[] = [];
    const unsub = store.handle.subscribe((s) => observed.push(s));

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => observed.length >= 2);

    unsub();

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 2);

    // Should only see initial + first inc, not the second
    assertEquals(observed, [{ count: 0 }, { count: 1 }]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("actions are processed sequentially", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    store.handle.dispatch({ id: "inc" });
    store.handle.dispatch({ id: "inc" });
    store.handle.dispatch({ id: "inc" });
    store.handle.dispatch({ id: "dec" });

    yield* settle(() => store.handle.getState().count === 2);

    assertEquals(store.handle.getState(), { count: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("process receives context and runs", () =>
  Effect.gen(function* () {
    let processRan = false;
    yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (_ctx: StoreContext<State, TestAction>) =>
        Effect.sync(() => {
          processRan = true;
        }),
    });
    yield* settle(() => processRan);
    assertEquals(processRan, true);
  }).pipe(Effect.scoped, Effect.runPromise));

// --- `put`, the deprecated alias of `dispatch` ----------------------------

Deno.test("put is the same function as dispatch on the store, the handle and the context", () =>
  Effect.gen(function* () {
    let ctx: StoreContext<State, TestAction> | undefined;
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (c) =>
        Effect.sync(() => {
          ctx = c;
        }),
    });
    yield* settle(() => ctx !== undefined);

    assertStrictEquals(store.put, store.dispatch);
    assertStrictEquals(store.handle.put, store.handle.dispatch);
    assertStrictEquals(ctx?.put, ctx?.dispatch);
    assertStrictEquals(ctx?.put, store.put);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("put still reduces and publishes, in order with dispatch", () =>
  Effect.gen(function* () {
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (ctx) => ctx.put({ id: "inc" }),
    });
    assertEquals(yield* store.select(), { count: 1 });

    const sub = yield* PubSub.subscribe(store.transitions);
    yield* store.put({ id: "inc" });
    yield* store.dispatch({ id: "dec" });
    store.handle.put({ id: "reset" });
    store.handle.dispatch({ id: "inc" });

    const published = yield* Effect.forEach(Array.from({ length: 4 }), () => PubSub.take(sub));
    assertEquals(published, [
      { action: { id: "inc" }, state: { count: 2 } },
      { action: { id: "dec" }, state: { count: 1 } },
      { action: { id: "reset" }, state: { count: 0 } },
      { action: { id: "inc" }, state: { count: 1 } },
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));
