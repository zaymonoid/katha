// A debugger debugging a debugger: `makeDevtools({ instrumentSelf })`.

import { assert, assertEquals } from "@std/assert";
import { Effect } from "effect";
import { makeDevtools, visibleState } from "../src/devtools.ts";
import { makeStore } from "../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "./test-helpers.ts";

const setup = Effect.gen(function* () {
  const devtoolsForDevtools = makeDevtools({ now: () => 0 });
  const appDevtools = makeDevtools({
    now: () => 0,
    instrumentSelf: devtoolsForDevtools.instrument,
  });
  const store = yield* makeStore(
    appDevtools.instrument<State, TestAction, never>({
      initialState: { count: 0 },
      reduce,
      process: () => Effect.void,
    }),
  );
  return {
    devtoolsForDevtools: devtoolsForDevtools.handle,
    appDevtools: appDevtools.handle,
    app: store.handle,
  };
});

const ids = (steps: readonly { kind: string; action?: { id: string } }[]) =>
  steps.map((s) => (s.kind === "action" ? s.action?.id : s.kind));

Deno.test("devtoolception: devtoolsForDevtools records appDevtools, not itself", () =>
  Effect.gen(function* () {
    const { devtoolsForDevtools, appDevtools, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => devtoolsForDevtools.getState().steps.length === 2);
    // Let any feedback loop show itself.
    yield* Effect.sleep(20);
    assertEquals(appDevtools.getState().steps.length, 2);
    assertEquals(ids(devtoolsForDevtools.getState().steps), [
      "devtools/recorded",
      "devtools/recorded",
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: travelling devtoolsForDevtools rewinds appDevtools, not the app", () =>
  Effect.gen(function* () {
    const { devtoolsForDevtools, appDevtools, app } = yield* setup;
    app.put({ id: "inc" });
    app.put({ id: "inc" });
    yield* settle(() => devtoolsForDevtools.getState().steps.length === 2);

    devtoolsForDevtools.put({ id: "devtools/jumped", data: { seq: 1 } });
    yield* settle(() => appDevtools.getState().steps.length === 1);
    assertEquals(app.getState(), { count: 2 });

    // The app keeps going; appDevtools is held, devtoolsForDevtools records.
    app.put({ id: "inc" });
    yield* settle(() => devtoolsForDevtools.getState().steps.length === 3);
    assertEquals(app.getState(), { count: 3 });
    assertEquals(appDevtools.getState().steps.length, 1);

    devtoolsForDevtools.put({ id: "devtools/live" });
    yield* settle(() => appDevtools.getState().steps.length === 3);
    assertEquals(visibleState(appDevtools.getState()), { count: 3 });
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: devtoolsForDevtools records appDevtools' playback, which still stops at live", () =>
  Effect.gen(function* () {
    const { devtoolsForDevtools, appDevtools, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => appDevtools.getState().steps.length === 3);
    appDevtools.put({ id: "devtools/speedSet", data: { ms: 50 } });
    appDevtools.put({ id: "devtools/playStarted" });
    yield* settle(() => appDevtools.getState().playing);
    yield* settle(() => !appDevtools.getState().playing);
    assertEquals(appDevtools.getState().cursor, null);
    assertEquals(app.getState(), { count: 3 });
    const recorded = ids(devtoolsForDevtools.getState().steps).filter(
      (id) => id !== "devtools/recorded",
    );
    assertEquals(recorded, [
      "devtools/speedSet",
      "devtools/playStarted",
      "devtools/playStepped",
      "devtools/playStepped",
      "devtools/playStopped",
    ]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: playing devtoolsForDevtools rewinds appDevtools step by step; the app stays put", () =>
  Effect.gen(function* () {
    const { devtoolsForDevtools, appDevtools, app } = yield* setup;
    for (let i = 0; i < 3; i++) app.put({ id: "inc" });
    yield* settle(() => devtoolsForDevtools.getState().steps.length === 3);
    const lengths: number[] = [];
    appDevtools.subscribe((s) => lengths.push(s.steps.length));
    devtoolsForDevtools.put({ id: "devtools/speedSet", data: { ms: 50 } });
    devtoolsForDevtools.put({ id: "devtools/playStarted" });
    yield* settle(() => devtoolsForDevtools.getState().playing);
    yield* settle(() => !devtoolsForDevtools.getState().playing);
    assertEquals(devtoolsForDevtools.getState().cursor, null);
    // The current state first, then one per devtoolsForDevtools step.
    assertEquals(lengths, [3, 1, 2, 3]);
    assertEquals(app.getState(), { count: 3 });
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("devtoolception: appDevtools plays on, held, while devtoolsForDevtools travels; live catches up", () =>
  Effect.gen(function* () {
    const { devtoolsForDevtools, appDevtools, app } = yield* setup;
    for (let i = 0; i < 6; i++) app.put({ id: "inc" });
    yield* settle(() => appDevtools.getState().steps.length === 6);
    appDevtools.put({ id: "devtools/speedSet", data: { ms: 50 } });
    appDevtools.put({ id: "devtools/playStarted" });
    yield* settle(() => appDevtools.getState().cursor === 2);

    // devtoolsForDevtools steps back one: appDevtools shows its previous state
    // and the app stays where it was. appDevtools' playback is a process like
    // any other: it keeps running on the live view, its steps recorded but held.
    const before = devtoolsForDevtools.getState().steps.length;
    devtoolsForDevtools.put({ id: "devtools/stepped", data: { by: -1 } });
    yield* settle(() => devtoolsForDevtools.getState().cursor !== null);
    const held = appDevtools.getState();
    const shown = app.getState();
    yield* settle(() =>
      devtoolsForDevtools
        .getState()
        .steps.some((s) => s.kind === "action" && s.action.id === "devtools/playStopped"),
    );
    assertEquals(appDevtools.getState(), held);
    assertEquals(app.getState(), shown);
    const recorded = ids(devtoolsForDevtools.getState().steps.slice(before));
    assertEquals(recorded.at(-1), "devtools/playStopped");
    assert(
      recorded.slice(0, -1).every((id) => id === "devtools/playStepped"),
      `${recorded}`,
    );

    // Going live lands where playback got to (here: live, stopped) at once.
    devtoolsForDevtools.put({ id: "devtools/live" });
    yield* settle(() => app.getState().count === 6);
    assertEquals(appDevtools.getState().cursor, null);
    assertEquals(appDevtools.getState().playing, false);
  }).pipe(Effect.scoped, Effect.runPromise));
