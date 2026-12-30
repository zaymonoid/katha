/// <reference lib="deno.ns" />

import { assertEquals, assertStrictEquals } from "@std/assert";
import { Effect } from "effect";
import { makeStore } from "../src/makeStore.ts";
import { createStoreRef } from "../src/ref.ts";
import { noop, reduce, type State, settle, type TestAction } from "./test-helpers.ts";

Deno.test("getState returns initial before attach", () => {
  const { ref } = createStoreRef<State, TestAction>({ count: 0 });
  assertEquals(ref.getState(), { count: 0 });
});

Deno.test("dispatch buffers actions before attach", () =>
  Effect.gen(function* () {
    const { ref, attach } = createStoreRef<State, TestAction>({ count: 0 });

    ref.dispatch({ id: "inc" });
    ref.dispatch({ id: "inc" });

    // State unchanged before attach
    assertEquals(ref.getState(), { count: 0 });

    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    attach(store);
    yield* settle(() => ref.getState().count === 2);

    assertEquals(ref.getState(), { count: 2 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("attach flushes buffered actions", () =>
  Effect.gen(function* () {
    const { ref, attach } = createStoreRef<State, TestAction>({ count: 0 });

    ref.dispatch({ id: "inc" });
    ref.dispatch({ id: "inc" });
    ref.dispatch({ id: "dec" });

    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    attach(store);
    yield* settle(() => ref.getState().count === 1);

    assertEquals(ref.getState(), { count: 1 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("subscribe before attach receives updates after attach", () =>
  Effect.gen(function* () {
    const { ref, attach } = createStoreRef<State, TestAction>({ count: 0 });

    const observed: State[] = [];
    ref.subscribe((s) => observed.push(s));

    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    attach(store);
    yield* settle(() => observed.length >= 1);

    // subscribe is replayed on attach — fires with initial state
    assertEquals(observed[0], { count: 0 });

    ref.dispatch({ id: "inc" });
    yield* settle(() => observed[observed.length - 1]?.count === 1);

    assertEquals(observed[observed.length - 1], { count: 1 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("unsubscribe before attach is honoured", () =>
  Effect.gen(function* () {
    const { ref, attach } = createStoreRef<State, TestAction>({ count: 0 });

    const observed: State[] = [];
    const unsub = ref.subscribe((s) => observed.push(s));
    unsub();

    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: noop,
    });
    attach(store);

    ref.dispatch({ id: "inc" });
    yield* settle(() => ref.getState().count === 1);

    // Should not have received any updates since we unsubbed before attach
    assertEquals(observed, []);
  }).pipe(Effect.scoped, Effect.runPromise));

// --- `put`, the deprecated alias of `dispatch` ----------------------------

Deno.test("ref.put is ref.dispatch, and a mix of both keeps its order across attach", () =>
  Effect.gen(function* () {
    type Tagged = { id: "tagged"; seq: number };
    const { ref, attach } = createStoreRef<number[], Tagged>([]);
    assertStrictEquals(ref.put, ref.dispatch);

    ref.put({ id: "tagged", seq: 1 });
    ref.dispatch({ id: "tagged", seq: 2 });
    ref.dispatch({ id: "tagged", seq: 3 });
    ref.put({ id: "tagged", seq: 4 });

    const store = yield* makeStore<number[], Tagged, never>({
      initialState: [],
      reduce: (seqs, a) => [...seqs, a.seq],
      process: noop,
    });
    attach(store);
    assertStrictEquals(ref.put, ref.dispatch);

    ref.put({ id: "tagged", seq: 5 });
    ref.dispatch({ id: "tagged", seq: 6 });
    yield* settle(() => ref.getState().length === 6);

    assertEquals(ref.getState(), [1, 2, 3, 4, 5, 6]);
  }).pipe(Effect.scoped, Effect.runPromise));
