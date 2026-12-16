/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import { Effect, PubSub } from "effect";
import { makeDevtools, visibleState, withTrigger } from "../src/devtools.ts";
import { makeStore } from "../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "./test-helpers.ts";

const setup = <R>(process: Parameters<typeof makeStore<State, TestAction, R>>[0]["process"]) =>
  Effect.gen(function* () {
    const devtools = makeDevtools<State, TestAction>({ now: () => 0 });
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
