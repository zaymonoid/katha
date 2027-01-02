/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import {
  type DebuggerAction,
  type DebuggerState,
  diff,
  effectsOf,
  formatPath,
  makeDebuggerReducer,
  makeDebuggerState,
  toSession,
  visibleState,
} from "../../src/debugger.ts";
import { reduce, type State, type TestAction } from "../test-helpers.ts";

type H = DebuggerState<State, TestAction>;
type DA = DebuggerAction<State, TestAction>;

const step = makeDebuggerReducer<State, TestAction>(reduce);
const run = (h: H, ...actions: DA[]): H => actions.reduce((acc, a) => step(acc, a) ?? acc, h);

/** Record actions as a live store would: each with its own exact reduction. */
const live = (h: H, ...actions: TestAction[]): H =>
  actions.reduce(
    (acc, action) =>
      run(acc, {
        id: "debugger/recorded",
        data: { action, state: reduce(visibleState(acc), action), at: 0, source: "handle" },
      }),
    h,
  );

const fresh = (maxAge?: number) => makeDebuggerState<State, TestAction>({ count: 0 }, maxAge);

Deno.test("recording appends steps and their states", () => {
  const h = live(fresh(), { id: "inc" }, { id: "inc" });
  assertEquals(
    h.steps.map((s) => s.seq),
    [1, 2],
  );
  assertEquals(visibleState(h), { count: 2 });
});

Deno.test("jumping shows a past state; stepping walks; live returns", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "inc" });
  h = run(h, { id: "debugger/jumped", data: { seq: 1 } });
  assertEquals(visibleState(h), { count: 1 });
  h = run(h, { id: "debugger/stepped", data: { by: 1 } });
  assertEquals(visibleState(h), { count: 2 });
  h = run(h, { id: "debugger/stepped", data: { by: 1 } });
  assertEquals(h.cursor, null, "stepping onto the last step goes live");
  h = run(h, { id: "debugger/jumped", data: { seq: 1 } }, { id: "debugger/live" });
  assertEquals(visibleState(h), { count: 3 });
});

Deno.test("playback: starts at the first step from live, steps, and stops on a hand move", () => {
  const h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "inc" });
  assertEquals([h.playing, h.speed], [false, 400]);
  // Nothing to play with fewer than two steps.
  assertEquals(step(live(fresh(), { id: "inc" }), { id: "debugger/playStarted" }), undefined);
  // Stepping while stopped, or stopping while stopped, does nothing.
  assertEquals(step(h, { id: "debugger/playStepped" }), undefined);
  assertEquals(step(h, { id: "debugger/playStopped" }), undefined);

  const p = run(h, { id: "debugger/playStarted" });
  assertEquals([p.playing, p.cursor], [true, 1]);
  assertEquals(step(p, { id: "debugger/playStarted" }), undefined);
  // From a past step it starts there.
  const mid = run(h, { id: "debugger/jumped", data: { seq: 2 } }, { id: "debugger/playStarted" });
  assertEquals(mid.cursor, 2);
  // Its own steps keep playing; the last goes live, and there it stops stepping.
  const p2 = run(p, { id: "debugger/playStepped" });
  assertEquals([p2.playing, p2.cursor], [true, 2]);
  const end = run(p2, { id: "debugger/playStepped" });
  assertEquals([end.playing, end.cursor], [true, null]);
  assertEquals(step(end, { id: "debugger/playStepped" }), undefined);
  assertEquals(run(end, { id: "debugger/playStopped" }).playing, false);

  // Moving the cursor by hand stops it, as does anything that resets history.
  for (const a of [
    { id: "debugger/jumped", data: { seq: 3 } },
    { id: "debugger/stepped", data: { by: -1 } },
    { id: "debugger/live" },
    { id: "debugger/committed" },
    { id: "debugger/reverted" },
    { id: "debugger/imported", data: toSession(h) },
  ] as DA[])
    assertEquals(run(p, a).playing, false, a.id);
  // Going live while already live still stops it.
  assertEquals(run(end, { id: "debugger/live" }).playing, false);
  // Recording doesn't.
  assertEquals(live(p, { id: "inc" }).playing, true);

  // Speed has a floor, and setting the same speed is a no-op.
  assertEquals(run(h, { id: "debugger/speedSet", data: { ms: 10 } }).speed, 50);
  assertEquals(step(h, { id: "debugger/speedSet", data: { ms: 400 } }), undefined);
  // Neither is part of a session.
  assertEquals(Object.keys(toSession(p)).sort(), ["base", "steps", "version"]);
});

Deno.test("actions recorded while travelling fold onto live history", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" });
  h = run(h, { id: "debugger/jumped", data: { seq: 1 } });
  // The frozen store reports its held state, not the action's effect.
  h = run(h, {
    id: "debugger/recorded",
    data: { action: { id: "inc" }, state: { count: 1 }, at: 0, source: "handle" },
  });
  assertEquals(visibleState(h), { count: 1 });
  h = run(h, { id: "debugger/live" });
  assertEquals(visibleState(h), { count: 3 });
});

Deno.test("commit folds history into the base; revert drops back to it", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" });
  assertEquals(visibleState(h), { count: 2 });
  h = run(h, { id: "debugger/committed" });
  assertEquals([h.steps.length, h.base], [0, { count: 2 }]);
  h = live(h, { id: "inc" });
  h = run(h, { id: "debugger/reverted" });
  assertEquals(visibleState(h), { count: 2 });
});

Deno.test("history beyond maxAge folds into the base", () => {
  const h = live(fresh(2), { id: "inc" }, { id: "inc" }, { id: "inc" });
  assertEquals(
    h.steps.map((s) => s.seq),
    [2, 3],
  );
  assertEquals(h.base, { count: 1 });
});

Deno.test("paused recording collapses actions into one set step", () => {
  let h = live(fresh(), { id: "inc" });
  h = run(h, { id: "debugger/recordingSet", data: { recording: false } });
  h = live(h, { id: "inc" }, { id: "inc" });
  const last = h.steps.at(-1);
  assertEquals(last?.kind === "set" && last.count, 2);
  assertEquals(visibleState(h), { count: 3 });
  // An import replays the paused stretch as its state.
  const imported = run(fresh(), { id: "debugger/imported", data: toSession(h) });
  assertEquals(imported.states, h.states);
});

Deno.test("a session round-trips through import, replayed by the reducer", () => {
  const h = live(fresh(), { id: "inc" }, { id: "inc" });
  const session = JSON.parse(JSON.stringify(toSession(h)));
  const imported = run(fresh(), { id: "debugger/imported", data: session });
  assertEquals(imported.states, h.states);
  assertEquals(imported.nextSeq, 3);
});

Deno.test("causes link a step to the steps its handlers put", () => {
  const trigger: TestAction = { id: "inc" };
  let h = live(fresh(), trigger);
  const put = (action: TestAction, by: TestAction) =>
    run(h, {
      id: "debugger/recorded",
      data: { action, state: visibleState(h), at: 0, source: "process", trigger: by },
    });
  const child: TestAction = { id: "dec" };
  h = put(child, trigger);
  h = put({ id: "reset" }, child);
  assertEquals(
    h.steps.map((s) => (s.kind === "action" ? s.cause : null)),
    [undefined, 1, 2],
  );
  assertEquals(effectsOf(h, 1), [2, 3]);
});

Deno.test("diff reports changed, added and removed paths, skipping shared subtrees", () => {
  const shared = { deep: { big: [1, 2, 3] } };
  const before = { shared, todos: [{ done: false }], gone: 1 };
  const after = { shared, todos: [{ done: true }, { done: false }], added: "x" };
  assertEquals(
    diff(before, after).map((c) => `${c.kind} ${formatPath(c.path)}`),
    ["changed todos[0].done", "added todos[1]", "removed gone", "added added"],
  );
});

// --- Restore ---------------------------------------------------------------

/** A restore that takes back a negative count, as a module would a claim. */
const clampAtZero = (s: State): State => (s.count < 0 ? { count: 0 } : s);
const restoring = makeDebuggerReducer<State, TestAction>(reduce, clampAtZero);
const runRestoring = (h: H, ...actions: DA[]): H =>
  actions.reduce((acc, a) => restoring(acc, a) ?? acc, h);

Deno.test("an import the store's restore changes gets a restored step after it", () => {
  const session = toSession(live(fresh(), { id: "dec" }, { id: "dec" }));
  const h = runRestoring(fresh(), { id: "debugger/imported", data: session });
  assertEquals(
    h.steps.map((s) => (s.kind === "set" ? s.label : s.action.id)),
    ["dec", "dec", "restored"],
  );
  assertEquals(visibleState(h), { count: 0 });
  // Stepping back one shows the state as imported.
  assertEquals(visibleState(runRestoring(h, { id: "debugger/stepped", data: { by: -1 } })), {
    count: -2,
  });
});

Deno.test("an import or commit the restore leaves alone gets no step", () => {
  const session = toSession(live(fresh(), { id: "inc" }));
  const h = runRestoring(fresh(), { id: "debugger/imported", data: session });
  assertEquals(h.steps.length, 1);
  const committed = runRestoring(h, { id: "debugger/committed" });
  assertEquals([committed.steps.length, committed.base], [0, { count: 1 }]);
});

Deno.test("committing at a step the restore changes restores the new base", () => {
  const h = live(fresh(), { id: "dec" }, { id: "inc" }, { id: "inc" });
  const at = run(h, { id: "debugger/jumped", data: { seq: 1 } });
  const committed = runRestoring(at, { id: "debugger/committed" });
  assertEquals(committed.base, { count: -1 });
  assertEquals(
    committed.steps.map((s) => s.kind === "set" && s.label),
    ["restored"],
  );
  assertEquals(visibleState(committed), { count: 0 });
  assertEquals(committed.cursor, null);
});

Deno.test("without a restore, import and commit are unchanged", () => {
  const session = toSession(live(fresh(), { id: "dec" }));
  const h = run(fresh(), { id: "debugger/imported", data: session });
  assertEquals([h.steps.length, visibleState(h)], [1, { count: -1 }]);
});

Deno.test("an action the store held folds onto live history even when recorded live", () => {
  // Put while the store still showed a past state, recorded after going live:
  // its transition's state is the held one, not its result.
  const h = live(fresh(), { id: "inc" }, { id: "inc" });
  const next = run(h, {
    id: "debugger/recorded",
    data: { action: { id: "inc" }, state: { count: 1 }, at: 0, source: "handle", held: true },
  });
  assertEquals(visibleState(next), { count: 3 });
});

Deno.test("moving the cursor, by hand or playback, drops a pinned selection", () => {
  const h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "inc" });
  const pin: DA = { id: "debugger/selected", data: { seq: 2, fromLog: true } };
  const moves: DA[] = [
    { id: "debugger/jumped", data: { seq: 1 } },
    { id: "debugger/stepped", data: { by: -1 } },
    // Live already: the cursor stays put, the selection still goes.
    { id: "debugger/live" },
    { id: "debugger/playStarted" },
    { id: "debugger/committed" },
    { id: "debugger/reverted" },
  ];
  for (const move of moves) {
    const { selected, reveal } = run(h, pin, move).view;
    assertEquals([move.id, selected, reveal], [move.id, null, true]);
  }
  const played = run(h, { id: "debugger/playStarted" }, pin, { id: "debugger/playStepped" });
  assertEquals(played.view.selected, null);
  // Recording doesn't move the cursor, so it keeps the selection.
  assertEquals(live(run(h, pin), { id: "inc" }).view.selected, 2);
  assertEquals(step(h, { id: "debugger/live" }), undefined);
});
