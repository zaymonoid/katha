/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import { Context, Effect, Layer, type Scope } from "effect";
import { TestClock } from "effect/testing";
import {
  combinators,
  debounce,
  take,
  takeEvery,
  takeLatest,
  takeLeading,
} from "../src/combinators.ts";
import { makeStore } from "../src/makeStore.ts";
import {
  letProcessSubscribe,
  reduce,
  type State,
  settle,
  type TestAction,
} from "./test-helpers.ts";

Deno.test("take resolves on matching action", () =>
  Effect.gen(function* () {
    let matched = false;
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          const action = yield* take(ctx, ["inc"]);
          assertEquals(action.id, "inc");
          matched = true;
        }),
    });
    yield* letProcessSubscribe;
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => matched);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("take ignores non-matching actions", () =>
  Effect.gen(function* () {
    let resolved = false;
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          yield* take(ctx, ["inc"]);
          resolved = true;
        }),
    });
    yield* letProcessSubscribe;
    store.handle.dispatch({ id: "dec" });
    yield* settle(() => store.handle.getState().count === -1);
    assertEquals(resolved, false);

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => resolved);
    assertEquals(resolved, true);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("takeEvery forks handler for each match", () =>
  Effect.gen(function* () {
    const handled: string[] = [];
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: takeEvery<State, TestAction, "inc", never>(["inc"], (action) =>
        Effect.sync(() => {
          handled.push(action.id);
        }),
      ),
    });
    yield* letProcessSubscribe;
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => handled.length >= 1);
    store.handle.dispatch({ id: "dec" }); // should be ignored
    yield* settle(() => store.handle.getState().count === 1);
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => handled.length >= 2);
    assertEquals(handled, ["inc", "inc"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("takeLatest cancels previous handler", () =>
  Effect.gen(function* () {
    const completed: number[] = [];
    let call = 0;
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: takeLatest<State, TestAction, "inc", never>(["inc"], () => {
        const myCall = ++call;
        return Effect.gen(function* () {
          yield* Effect.sleep("50 millis");
          completed.push(myCall);
        });
      }),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" }); // call 1 — should be cancelled
    yield* settle(() => call >= 1);
    store.handle.dispatch({ id: "inc" }); // call 2 — should complete
    yield* settle(() => call >= 2);

    yield* TestClock.adjust("100 millis");
    yield* settle(() => completed.length >= 1);

    assertEquals(completed, [2]);
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise));

Deno.test("takeLeading ignores while handler runs", () =>
  Effect.gen(function* () {
    const completed: number[] = [];
    let call = 0;
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: takeLeading<State, TestAction, "inc", never>(["inc"], () => {
        const myCall = ++call;
        return Effect.gen(function* () {
          yield* Effect.sleep("50 millis");
          completed.push(myCall);
        });
      }),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" }); // call 1 — accepted
    yield* settle(() => call >= 1);
    store.handle.dispatch({ id: "inc" }); // call 2 — should be ignored (1 still running)
    yield* settle(() => store.handle.getState().count === 2);

    yield* TestClock.adjust("100 millis");
    yield* settle(() => completed.length >= 1);

    // Only the first handler should have run
    assertEquals(completed, [1]);
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise));

Deno.test("debounce fires after quiet period", () =>
  Effect.gen(function* () {
    const handled: string[] = [];
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: debounce<State, TestAction, "inc", never>("100 millis", ["inc"], (action) =>
        Effect.sync(() => {
          handled.push(action.id);
        }),
      ),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 1);

    yield* TestClock.adjust("100 millis");
    yield* settle(() => handled.length >= 1);

    assertEquals(handled, ["inc"]);
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise));

Deno.test("debounce resets timer on repeated actions", () =>
  Effect.gen(function* () {
    const handled: string[] = [];
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: debounce<State, TestAction, "inc", never>("100 millis", ["inc"], (action) =>
        Effect.sync(() => {
          handled.push(action.id);
        }),
      ),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 1);

    // Advance only 50ms — handler should not have fired yet
    yield* TestClock.adjust("50 millis");
    yield* settle(() => store.handle.getState().count === 1);
    assertEquals(handled, []);

    // Fire again — resets the debounce timer
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 2);

    // Advance 50ms from the second fire — still not enough (need 100ms from last)
    yield* TestClock.adjust("50 millis");
    yield* settle(() => store.handle.getState().count === 2);
    assertEquals(handled, []);

    // Now complete the 100ms quiet period after the last action
    yield* TestClock.adjust("50 millis");
    yield* settle(() => handled.length >= 1);
    assertEquals(handled, ["inc"]);
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise));

Deno.test("multiple combinators on the same store", () =>
  Effect.gen(function* () {
    const log: string[] = [];
    const store = yield* makeStore<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: (ctx) =>
        Effect.gen(function* () {
          // takeEvery on "inc" — logs every inc
          yield* takeEvery<State, TestAction, "inc", never>(["inc"], () =>
            Effect.sync(() => {
              log.push("every:inc");
            }),
          )(ctx);
          // takeLatest on "dec" — only the last dec handler completes
          yield* takeLatest<State, TestAction, "dec", never>(["dec"], () =>
            Effect.gen(function* () {
              yield* Effect.sleep("50 millis");
              log.push("latest:dec");
            }),
          )(ctx);
          // debounce on "reset" — fires after quiet period
          yield* debounce<State, TestAction, "reset", never>("100 millis", ["reset"], () =>
            Effect.sync(() => {
              log.push("debounce:reset");
            }),
          )(ctx);
        }),
    });
    yield* letProcessSubscribe;

    // Fire inc twice — takeEvery should handle both
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => log.length >= 1);
    store.handle.dispatch({ id: "inc" });
    yield* settle(() => log.length >= 2);
    assertEquals(log.filter((e) => e === "every:inc").length, 2);

    // Fire dec twice — takeLatest should cancel the first
    store.handle.dispatch({ id: "dec" });
    yield* settle(() => store.handle.getState().count === 1);
    store.handle.dispatch({ id: "dec" });
    yield* settle(() => store.handle.getState().count === 0);

    yield* TestClock.adjust("100 millis");
    yield* settle(() => log.includes("latest:dec"));
    assertEquals(log.filter((e) => e === "latest:dec").length, 1);

    // Fire reset — debounce should wait for quiet period
    store.handle.dispatch({ id: "reset" });
    yield* settle(() => store.handle.getState().count === 0);

    yield* TestClock.adjust("100 millis");
    yield* settle(() => log.includes("debounce:reset"));
    assertEquals(log.filter((e) => e === "debounce:reset").length, 1);

    // Verify all three combinators fired
    assertEquals(log, ["every:inc", "every:inc", "latest:dec", "debounce:reset"]);
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise));

// ---------------------------------------------------------------------------
// Requirements: a handler's services reach the store; its Scope is the store's
// ---------------------------------------------------------------------------

class Greeter extends Context.Service<Greeter, { readonly greet: Effect.Effect<string> }>()(
  "test/Greeter",
) {}

Deno.test("a handler reads a service provided to the store", () =>
  Effect.gen(function* () {
    const heard: string[] = [];
    const store = yield* makeStore({
      initialState: { count: 0 } as State,
      reduce,
      process: takeEvery<State, TestAction, "inc", Greeter>(["inc"], () =>
        Effect.gen(function* () {
          const greeter = yield* Greeter;
          heard.push(yield* greeter.greet);
        }),
      ),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => heard.length === 1);
    assertEquals(heard, ["hello"]);
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.succeed(Greeter, { greet: Effect.succeed("hello") })),
    Effect.runPromise,
  ));

Deno.test("a process started from a handler keeps running after the handler returns", () =>
  Effect.gen(function* () {
    let decs = 0;
    // The handler's Scope is the store's: the listener `onDec` forks into it
    // outlives the handler that started it.
    const onDec = takeEvery<State, TestAction, "dec", never>(["dec"], () =>
      Effect.sync(() => {
        decs++;
      }),
    );
    const store = yield* makeStore({
      initialState: { count: 0 } as State,
      reduce,
      process: takeEvery<State, TestAction, "inc", Scope.Scope>(["inc"], (_action, ctx) =>
        onDec(ctx),
      ),
    });
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "inc" });
    yield* settle(() => store.handle.getState().count === 1);
    yield* letProcessSubscribe;

    store.handle.dispatch({ id: "dec" });
    yield* settle(() => decs === 1);
    assertEquals(decs, 1);
  }).pipe(Effect.scoped, Effect.runPromise));

// Compile-time only: type-checked, never run.
type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
const assertType = <_T extends true>(): void => {};

const _types = () => {
  const { takeEvery, takeLatest, takeLeading, debounce } = combinators<State, TestAction>();
  const usesGreeter = () => Effect.asVoid(Effect.flatMap(Greeter, (g) => g.greet));

  // Every combinator passes a handler's requirements on to its process…
  const processes = [
    takeEvery(["inc"], usesGreeter),
    takeLatest(["inc"], usesGreeter),
    takeLeading(["inc"], usesGreeter),
    debounce("1 millis", ["inc"], usesGreeter),
  ] as const;
  type Required = Effect.Services<ReturnType<(typeof processes)[number]>>;
  assertType<Equals<Required, Greeter | Scope.Scope>>();

  // …and on to the store, combined across processes.
  const store = makeStore({
    initialState: { count: 0 } as State,
    reduce,
    process: (ctx) =>
      Effect.gen(function* () {
        for (const process of processes) yield* process(ctx);
      }),
  });
  assertType<Equals<Effect.Services<typeof store>, Greeter | Scope.Scope>>();
};
