/// <reference lib="deno.ns" />

import { assertEquals } from "@std/assert";
import {
  type DevtoolsAction,
  type DevtoolsState,
  diff,
  effectsOf,
  formatPath,
  makeDevtoolsReducer,
  makeDevtoolsState,
  toSession,
  visibleState,
} from "../src/devtools.ts";
import { reduce, type State, type TestAction } from "./test-helpers.ts";

type H = DevtoolsState<State, TestAction>;
type DA = DevtoolsAction<State, TestAction>;

const step = makeDevtoolsReducer<State, TestAction>(reduce);
const run = (h: H, ...actions: DA[]): H => actions.reduce((acc, a) => step(acc, a) ?? acc, h);

/** Record actions as a live store would: each with its own exact reduction. */
const live = (h: H, ...actions: TestAction[]): H =>
  actions.reduce(
    (acc, action) =>
      run(acc, {
        id: "devtools/recorded",
        data: { action, state: reduce(visibleState(acc), action), at: 0, source: "handle" },
      }),
    h,
  );

const fresh = (maxAge?: number) => makeDevtoolsState<State, TestAction>({ count: 0 }, maxAge);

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
  h = run(h, { id: "devtools/jumped", data: { seq: 1 } });
  assertEquals(visibleState(h), { count: 1 });
  h = run(h, { id: "devtools/stepped", data: { by: 1 } });
  assertEquals(visibleState(h), { count: 2 });
  h = run(h, { id: "devtools/stepped", data: { by: 1 } });
  assertEquals(h.cursor, null, "stepping onto the last step goes live");
  h = run(h, { id: "devtools/jumped", data: { seq: 1 } }, { id: "devtools/live" });
  assertEquals(visibleState(h), { count: 3 });
});

Deno.test("actions recorded while travelling fold onto live history", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" });
  h = run(h, { id: "devtools/jumped", data: { seq: 1 } });
  // The frozen store reports its held state, not the action's effect.
  h = run(h, {
    id: "devtools/recorded",
    data: { action: { id: "inc" }, state: { count: 1 }, at: 0, source: "handle" },
  });
  assertEquals(visibleState(h), { count: 1 });
  h = run(h, { id: "devtools/live" });
  assertEquals(visibleState(h), { count: 3 });
});

Deno.test("skipping re-folds the reducer over later steps", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "dec" });
  h = run(h, { id: "devtools/skipToggled", data: { seq: 2 } });
  assertEquals(h.states, [{ count: 1 }, { count: 1 }, { count: 0 }]);
  h = run(h, { id: "devtools/skipToggled", data: { seq: 2 } });
  assertEquals(visibleState(h), { count: 1 });
});

Deno.test("sweep drops skipped steps; commit folds history into the base", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "inc" });
  h = run(h, { id: "devtools/skipToggled", data: { seq: 2 } }, { id: "devtools/swept" });
  assertEquals(
    h.steps.map((s) => s.seq),
    [1, 3],
  );
  assertEquals(visibleState(h), { count: 2 });
  h = run(h, { id: "devtools/committed" });
  assertEquals([h.steps.length, h.base], [0, { count: 2 }]);
  h = live(h, { id: "inc" });
  h = run(h, { id: "devtools/reverted" });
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
  h = run(h, { id: "devtools/recordingSet", data: { recording: false } });
  h = live(h, { id: "inc" }, { id: "inc" });
  const last = h.steps.at(-1);
  assertEquals(last?.kind === "set" && last.count, 2);
  assertEquals(visibleState(h), { count: 3 });
  // Skipping an earlier step still replays the paused stretch as its state.
  h = run(h, { id: "devtools/skipToggled", data: { seq: 1 } });
  assertEquals(visibleState(h), { count: 3 });
});

Deno.test("editing state while travelling forks history there", () => {
  let h = live(fresh(), { id: "inc" }, { id: "inc" }, { id: "inc" });
  h = run(
    h,
    { id: "devtools/jumped", data: { seq: 1 } },
    { id: "devtools/stateSet", data: { state: { count: 10 }, label: "edit", at: 0 } },
  );
  assertEquals(h.steps.length, 2);
  assertEquals([h.cursor, visibleState(h)], [null, { count: 10 }]);
});

Deno.test("a session round-trips through import, replayed by the reducer", () => {
  const h = run(live(fresh(), { id: "inc" }, { id: "inc" }), {
    id: "devtools/skipToggled",
    data: { seq: 1 },
  });
  const session = JSON.parse(JSON.stringify(toSession(h)));
  const imported = run(fresh(), { id: "devtools/imported", data: session });
  assertEquals(imported.states, h.states);
  assertEquals(imported.nextSeq, 3);
});

Deno.test("causes link a step to the steps its handlers put", () => {
  const trigger: TestAction = { id: "inc" };
  let h = live(fresh(), trigger);
  const put = (action: TestAction, by: TestAction) =>
    run(h, {
      id: "devtools/recorded",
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
