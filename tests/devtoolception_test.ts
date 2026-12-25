// A debugger debugging a debugger: `makeDevtools({ instrumentSelf })`.

import { assert, assertEquals } from "@std/assert";
import { Effect } from "effect";
import { makeDevtools, visibleState } from "../src/devtools.ts";
import { makeStore } from "../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "./test-helpers.ts";

const setup = Effect.gen(function* () {
  const outer = makeDevtools({ now: () => 0 });
  const inner = makeDevtools({ now: () => 0, instrumentSelf: outer.instrument });
  const store = yield* makeStore(
    inner.instrument<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: () => Effect.void,
    }),
  );
  return { outer: outer.handle, inner: inner.handle, app: store.handle };
});

const ids = (steps: readonly { kind: string; action?: { id: string } }[]) =>
  steps.map((s) => (s.kind === "action" ? s.action?.id : s.kind));

Deno.test("devtoolception: the outer debugger records the inner one, not itself", () =>
  Effect.gen(function* () {
    const { outer, inner, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => outer.getState().steps.length === 2);
    // Let any feedback loop show itself.
    yield* Effect.sleep(20);
    assertEquals(inner.getState().steps.length, 2);
    assertEquals(ids(outer.getState().steps), ["devtools/recorded", "devtools/recorded"]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: travelling the outer rewinds the inner debugger, not the app", () =>
  Effect.gen(function* () {
    const { outer, inner, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => outer.getState().steps.length === 2);

    outer.put({ id: "devtools/jumped", data: { seq: 1 } });
    yield* settle(() => inner.getState().steps.length === 1);
    assertEquals(app.getState(), { count: 2 });

    // The app keeps going; the inner debugger is held, the outer records.
    app.put({ id: "inc" });
    yield* settle(() => outer.getState().steps.length === 3);
    assertEquals(app.getState(), { count: 3 });
    assertEquals(inner.getState().steps.length, 1);

    outer.put({ id: "devtools/live" });
    yield* settle(() => inner.getState().steps.length === 3);
    assertEquals(visibleState(inner.getState()), { count: 3 });
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: the outer records the inner's playback, which still stops at live", () =>
  Effect.gen(function* () {
    const { outer, inner, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => inner.getState().steps.length === 3);
    inner.put({ id: "devtools/speedSet", data: { ms: 50 } });
    inner.put({ id: "devtools/playStarted" });
    yield* settle(() => inner.getState().playing);
    yield* settle(() => !inner.getState().playing);
    assertEquals(inner.getState().cursor, null);
    assertEquals(app.getState(), { count: 3 });
    const recorded = ids(outer.getState().steps).filter((id) => id !== "devtools/recorded");
    assertEquals(recorded, [
      "devtools/speedSet",
      "devtools/playStarted",
      "devtools/playStepped",
      "devtools/playStepped",
      "devtools/playStopped",
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: playing the outer rewinds the inner step by step; the app stays put", () =>
  Effect.gen(function* () {
    const { outer, inner, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => outer.getState().steps.length === 3);
    const lengths: number[] = [];
    inner.subscribe((s) => lengths.push(s.steps.length));
    outer.put({ id: "devtools/speedSet", data: { ms: 50 } });
    outer.put({ id: "devtools/playStarted" });
    yield* settle(() => outer.getState().playing);
    yield* settle(() => !outer.getState().playing);
    assertEquals(outer.getState().cursor, null);
    // The current state first, then one per outer step.
    assertEquals(lengths, [3, 1, 2, 3]);
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: the inner plays on, held, while the outer travels; live catches up", () =>
  Effect.gen(function* () {
    const { outer, inner, app } = yield* setup;
    for (let i = 0; i < 6; i++) app.put({ id: "inc" });
    yield* settle(() => inner.getState().steps.length === 6);
    inner.put({ id: "devtools/speedSet", data: { ms: 50 } });
    inner.put({ id: "devtools/playStarted" });
    yield* settle(() => inner.getState().cursor === 2);

    // The outer steps back one: the inner shows its previous state and the app
    // stays where it was. The inner's playback is a process like any other:
    // it keeps running on the live view, its steps recorded but held.
    const before = outer.getState().steps.length;
    outer.put({ id: "devtools/stepped", data: { by: -1 } });
    yield* settle(() => outer.getState().cursor !== null);
    const held = inner.getState();
    const shown = app.getState();
    yield* settle(() =>
      outer
        .getState()
        .steps.some((s) => s.kind === "action" && s.action.id === "devtools/playStopped"),
    );
    assertEquals(inner.getState(), held);
    assertEquals(app.getState(), shown);
    const recorded = ids(outer.getState().steps.slice(before));
    assertEquals(recorded.at(-1), "devtools/playStopped");
    assert(
      recorded.slice(0, -1).every((id) => id === "devtools/playStepped"),
      `${recorded}`,
    );

    // Going live lands where playback got to (here: live, stopped) at once.
    outer.put({ id: "devtools/live" });
    yield* settle(() => app.getState().count === 6);
    assertEquals(inner.getState().cursor, null);
    assertEquals(inner.getState().playing, false);
  }).pipe(Effect.scoped, Effect.runPromise));
