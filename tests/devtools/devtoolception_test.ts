// A debugger debugging a debugger: `makeDebugger({ instrumentSelf })`.

import { assert, assertEquals } from "@std/assert";
import { Effect } from "effect";
import { makeDebugger, visibleState } from "../../src/debugger.ts";
import { makeStore } from "../../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "../test-helpers.ts";

const setup = Effect.gen(function* () {
  const debuggerForDebugger = makeDebugger({ now: () => 0 });
  const appDebugger = makeDebugger({
    now: () => 0,
    instrumentSelf: debuggerForDebugger.instrument,
  });
  const store = yield* makeStore(
    appDebugger.instrument<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: () => Effect.void,
    }),
  );
  return {
    debuggerForDebugger: debuggerForDebugger.handle,
    appDebugger: appDebugger.handle,
    app: store.handle,
  };
});

const ids = (steps: readonly { kind: string; action?: { id: string } }[]) =>
  steps.map((s) => (s.kind === "action" ? s.action?.id : s.kind));

Deno.test("devtoolception: debuggerForDebugger records appDebugger, not itself", () =>
  Effect.gen(function* () {
    const { debuggerForDebugger, appDebugger, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => debuggerForDebugger.getState().steps.length === 2);
    // Let any feedback loop show itself.
    yield* Effect.sleep(20);
    assertEquals(appDebugger.getState().steps.length, 2);
    assertEquals(ids(debuggerForDebugger.getState().steps), [
      "debugger/recorded",
      "debugger/recorded",
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: travelling debuggerForDebugger rewinds appDebugger, not the app", () =>
  Effect.gen(function* () {
    const { debuggerForDebugger, appDebugger, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => debuggerForDebugger.getState().steps.length === 2);

    debuggerForDebugger.put({ id: "debugger/jumped", data: { seq: 1 } });
    yield* settle(() => appDebugger.getState().steps.length === 1);
    assertEquals(app.getState(), { count: 2 });

    // The app keeps going; appDebugger is held, debuggerForDebugger records.
    app.put({ id: "inc" });
    yield* settle(() => debuggerForDebugger.getState().steps.length === 3);
    assertEquals(app.getState(), { count: 3 });
    assertEquals(appDebugger.getState().steps.length, 1);

    debuggerForDebugger.put({ id: "debugger/live" });
    yield* settle(() => appDebugger.getState().steps.length === 3);
    assertEquals(visibleState(appDebugger.getState()), { count: 3 });
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: debuggerForDebugger records appDebugger's playback, which still stops at live", () =>
  Effect.gen(function* () {
    const { debuggerForDebugger, appDebugger, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => appDebugger.getState().steps.length === 3);
    appDebugger.put({ id: "debugger/speedSet", data: { ms: 50 } });
    appDebugger.put({ id: "debugger/playStarted" });
    yield* settle(() => appDebugger.getState().playing);
    yield* settle(() => !appDebugger.getState().playing);
    assertEquals(appDebugger.getState().cursor, null);
    assertEquals(app.getState(), { count: 3 });
    const recorded = ids(debuggerForDebugger.getState().steps).filter(
      (id) => id !== "debugger/recorded",
    );
    assertEquals(recorded, [
      "debugger/speedSet",
      "debugger/playStarted",
      "debugger/playStepped",
      "debugger/playStepped",
      "debugger/playStopped",
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: playing debuggerForDebugger rewinds appDebugger step by step; the app stays put", () =>
  Effect.gen(function* () {
    const { debuggerForDebugger, appDebugger, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => debuggerForDebugger.getState().steps.length === 3);
    const lengths: number[] = [];
    appDebugger.subscribe((s) => lengths.push(s.steps.length));
    debuggerForDebugger.put({ id: "debugger/speedSet", data: { ms: 50 } });
    debuggerForDebugger.put({ id: "debugger/playStarted" });
    yield* settle(() => debuggerForDebugger.getState().playing);
    yield* settle(() => !debuggerForDebugger.getState().playing);
    assertEquals(debuggerForDebugger.getState().cursor, null);
    // The current state first, then one per debuggerForDebugger step.
    assertEquals(lengths, [3, 1, 2, 3]);
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: appDebugger plays on, held, while debuggerForDebugger travels; live catches up", () =>
  Effect.gen(function* () {
    const { debuggerForDebugger, appDebugger, app } = yield* setup;
    for (let i = 0; i < 6; i++) app.put({ id: "inc" });
    yield* settle(() => appDebugger.getState().steps.length === 6);
    appDebugger.put({ id: "debugger/speedSet", data: { ms: 50 } });
    appDebugger.put({ id: "debugger/playStarted" });
    yield* settle(() => appDebugger.getState().cursor === 2);

    // debuggerForDebugger steps back one: appDebugger shows its previous state
    // and the app stays where it was. appDebugger's playback is a process like
    // any other: it keeps running on the live view, its steps recorded but held.
    const before = debuggerForDebugger.getState().steps.length;
    debuggerForDebugger.put({ id: "debugger/stepped", data: { by: -1 } });
    yield* settle(() => debuggerForDebugger.getState().cursor !== null);
    const held = appDebugger.getState();
    const shown = app.getState();
    yield* settle(() =>
      debuggerForDebugger
        .getState()
        .steps.some((s) => s.kind === "action" && s.action.id === "debugger/playStopped"),
    );
    assertEquals(appDebugger.getState(), held);
    assertEquals(app.getState(), shown);
    const recorded = ids(debuggerForDebugger.getState().steps.slice(before));
    assertEquals(recorded.at(-1), "debugger/playStopped");
    assert(
      recorded.slice(0, -1).every((id) => id === "debugger/playStepped"),
      `${recorded}`,
    );

    // Going live lands where playback got to (here: live, stopped) at once.
    debuggerForDebugger.put({ id: "debugger/live" });
    yield* settle(() => app.getState().count === 6);
    assertEquals(appDebugger.getState().cursor, null);
    assertEquals(appDebugger.getState().playing, false);
  }).pipe(Effect.scoped, Effect.runPromise));
