/// <reference lib="deno.ns" />

import { Window } from "happy-dom";

// A minimal DOM before Lit loads — it reads these globals at import time.
const win = new Window();
Object.assign(globalThis, {
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  customElements: win.customElements,
});

import { assert, assertEquals } from "@std/assert";
import { Effect } from "effect";
import type { DebuggerAction, DebuggerState, HandlerRun } from "../../src/debugger.ts";
import { makeDebugger, makeDebuggerReducer, makeDebuggerState } from "../../src/debugger.ts";
import {
  ancestorsOf,
  chainOf,
  clampLogWidth,
  filterSteps,
  flattenTree,
  formatDelta,
  formatDuration,
  isAtBottom,
  isLabelHidden,
  labelCounts,
  labelGroups,
  layoutRuns,
  parseAction,
  parseLogWidth,
  parseSession,
  pathKey,
  previewValue,
  revealScroll,
  roleIn,
  runDuration,
  runName,
  splitColumns,
  statusCounts,
  stepLabel,
  timeWindow,
  traceTree,
} from "../../src/devtools/debugger-ui.ts";
import {
  makeViewState,
  reduceView,
  type ViewAction,
  type ViewState,
} from "../../src/devtools/view.ts";
import { makeStore } from "../../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "../test-helpers.ts";

const sanitize = { sanitizeResources: false, sanitizeOps: false };

type H = DebuggerState<State, TestAction>;
type DA = DebuggerAction<State, TestAction>;

const step = makeDebuggerReducer<State, TestAction>(reduce);
const run = (h: H, ...actions: DA[]): H => actions.reduce((acc, a) => step(acc, a) ?? acc, h);

/** Record `action`, optionally put by `trigger`'s handler, at time `at`. */
const rec = (h: H, action: TestAction, at: number, trigger?: TestAction): H =>
  run(h, {
    id: "debugger/recorded",
    data: {
      action,
      state: reduce(h.states.at(-1) ?? h.base, action),
      at,
      source: trigger ? "process" : "handle",
      ...(trigger && { trigger }),
    },
  });

/**
 * #1 inc (ui) → #2 dec → #4 reset; #1 → #3 inc; #5 dec (ui, unrelated).
 */
const makeHistory = (): H => {
  const a1: TestAction = { id: "inc" };
  const a2: TestAction = { id: "dec" };
  const a3: TestAction = { id: "inc" };
  const a4: TestAction = { id: "reset" };
  const a5: TestAction = { id: "dec" };
  let h = makeDebuggerState<State, TestAction>({ count: 0 });
  h = rec(h, a1, 1000);
  h = rec(h, a2, 1010, a1);
  h = rec(h, a3, 1012, a1);
  h = rec(h, a4, 1500, a2);
  h = rec(h, a5, 3000);
  return h;
};

Deno.test("stepLabel and labelCounts", () => {
  const h = makeHistory();
  assertEquals(h.steps.map(stepLabel), ["inc", "dec", "inc", "reset", "dec"]);
  assertEquals(labelCounts(h.steps), [
    { label: "inc", count: 2 },
    { label: "dec", count: 2 },
    { label: "reset", count: 1 },
  ]);
  assertEquals(
    stepLabel({ kind: "set", seq: 1, at: 0, state: {}, label: "paused", count: 3 }),
    "paused (3 actions)",
  );
});

Deno.test("filterSteps by text and hidden labels", () => {
  const h = makeHistory();
  const seqs = (text: string, hidden: string[] = []) =>
    filterSteps(h.steps, text, hidden).map((s) => s.seq);
  assertEquals(seqs(""), [1, 2, 3, 4, 5]);
  assertEquals(seqs("DE"), [2, 5]);
  assertEquals(seqs("  inc "), [1, 3]);
  assertEquals(seqs("", ["inc", "dec"]), [4]);
  assertEquals(seqs("e", ["reset"]), [2, 5]);
});

Deno.test("labelGroups: longest shared prefix on / boundaries", () => {
  const prefixes = (labels: string[]) => labelGroups(labels).map((g) => g.prefix);
  assertEquals(labelGroups(["todos/added", "x", "todos/toggled", "todos/added"]), [
    { prefix: "todos/", labels: ["todos/added", "todos/toggled"] },
  ]);
  assertEquals(prefixes(["katha/query/started", "katha/query/success"]), ["katha/query/"]);
  // A shorter prefix covering more labels is its own group.
  assertEquals(prefixes(["app/query/started", "app/mutation/started", "app/query/success"]), [
    "app/",
    "app/query/",
  ]);
  // Mutations sit under katha/query/: one katha/query/* group covers both, mutations nest inside.
  assertEquals(
    prefixes(["katha/query/started", "katha/query/mutation/run", "katha/query/mutation/started"]),
    ["katha/query/", "katha/query/mutation/"],
  );
  // Segments, not characters: no `to*` for `todos/a` and `topics/b`.
  assertEquals(prefixes(["todos/a", "topics/b", "inc", "dec"]), []);
  // A label equal to a prefix's stem isn't under it.
  assertEquals(prefixes(["todos", "todos/a"]), []);
});

Deno.test("hiding and filtering by prefix pattern", () => {
  assert(isLabelHidden(["todos/*"], "todos/added"));
  assert(isLabelHidden(["todos/*"], "todos/a/b"));
  assert(!isLabelHidden(["todos/*"], "todos"));
  assert(!isLabelHidden(["todos/*"], "todosX/a"));
  assert(isLabelHidden(["inc"], "inc"));
  const steps = ["todos/added", "todos/toggled", "filter/set", "todos/added"].map(
    (id, i) => ({ kind: "action", seq: i + 1, at: 0, action: { id }, source: "handle" }) as const,
  );
  const seqs = (text: string, hidden: string[] = []) =>
    filterSteps(steps, text, hidden).map((s) => s.seq);
  assertEquals(seqs("", ["todos/*"]), [3]);
  assertEquals(seqs("Todos/*"), [1, 2, 4]);
  assertEquals(seqs("todos/*", ["todos/toggled"]), [1, 4]);
});

Deno.test("ancestors, chains and roles", () => {
  const h = makeHistory();
  assertEquals(ancestorsOf(h, 4), [2, 1]);
  assertEquals(ancestorsOf(h, 1), []);
  assertEquals(chainOf(h, 1), { ancestors: [], effects: [2, 3, 4] });
  assertEquals(chainOf(h, 2), { ancestors: [1], effects: [4] });
  const chain = chainOf(h, 2);
  assertEquals(
    [1, 2, 3, 4, 5].map((s) => roleIn(chain, 2, s)),
    ["ancestor", "selected", "none", "effect", "none"],
  );
});

Deno.test("traceTree draws the whole causal tree from the root trigger", () => {
  const h = makeHistory();
  const rows = traceTree(h, 4).map((r) => [r.seq, r.depth, r.role, r.source]);
  assertEquals(rows, [
    [1, 0, "ancestor", "handle"],
    [2, 1, "ancestor", "process"],
    [4, 2, "selected", "process"],
    [3, 1, "none", "process"],
  ]);
  assertEquals(
    traceTree(h, 5).map((r) => r.seq),
    [5],
  );
  assertEquals(traceTree(h, 99), []);
});

Deno.test("flattenTree expands to autoDepth and flips toggled nodes", () => {
  const value = { todos: [{ text: "a" }], n: 1 };
  const rows = (toggled: string[], depth = 1) =>
    flattenTree(value, new Set(toggled), depth).map(
      (r) => `${"  ".repeat(r.depth)}${r.name ?? "$"}${r.expanded ? "" : `=${r.preview}`}`,
    );
  assertEquals(rows([]), ["$", "  todos=Array(1)", "  n=1"]);
  assertEquals(rows([pathKey(["todos"])]), ["$", "  todos", "    0={text}", "  n=1"]);
  assertEquals(rows([], 3), ["$", "  todos", "    0", '      text="a"', "  n=1"]);
  // Toggling a node that is open by default closes it.
  assertEquals(rows([pathKey(["todos"])], 3), ["$", "  todos=Array(1)", "  n=1"]);
  // Empty containers aren't expandable.
  assertEquals(flattenTree({}, new Set())[0].expandable, false);
});

Deno.test("previewValue and durations", () => {
  assertEquals(previewValue("hi"), '"hi"');
  assertEquals(previewValue(null), "null");
  assertEquals(previewValue([1, 2]), "Array(2)");
  assertEquals(previewValue({ a: 1, b: 2 }), "{a, b}");
  assertEquals(previewValue("x".repeat(100), 10), `"xxxxxxxx…`);
  assertEquals(formatDuration(12.4), "12ms");
  assertEquals(formatDuration(1250), "1.25s");
  assertEquals(formatDuration(125_000), "2m 05s");
  assertEquals(formatDelta(1010, 1000), "+10ms");
  assertEquals(formatDelta(1010, undefined), "");
});

Deno.test("parseAction and parseSession validate shape", () => {
  assertEquals(parseAction('{"id":"inc"}'), { ok: true, value: { id: "inc" } });
  assertEquals(parseAction('{"data":1}').ok, false);
  assertEquals(parseAction("{nope").ok, false);
  const session = { version: 1 as const, base: { count: 0 }, steps: [] };
  assertEquals(parseSession(JSON.stringify(session)), { ok: true, value: session });
  assertEquals(parseSession('{"version":2,"steps":[]}').ok, false);
});

Deno.test("reduceView", () => {
  const go = (s: ViewState, ...as: ViewAction[]) =>
    as.reduce((acc, a) => reduceView(acc, a) ?? acc, s);
  const s = go(
    makeViewState(),
    { id: "debugger/selected", data: { seq: 3 } },
    { id: "debugger/nodeToggled", data: { key: "a" } },
    { id: "debugger/labelToggled", data: { label: "inc" } },
    { id: "debugger/labelToggled", data: { label: "dec" } },
    { id: "debugger/labelToggled", data: { label: "inc" } },
  );
  assertEquals([s.selected, s.toggled, s.hidden], [3, ["a"], ["dec"]]);
  // A tab switch resets tree toggles.
  const t = go(s, { id: "debugger/tabSet", data: { tab: "state" } });
  assertEquals([t.tab, t.toggled], ["state", []]);
});

Deno.test("reduceView: picking a row in the log keeps the log's scroll, anything else reveals", () => {
  const s = makeViewState();
  assertEquals(s.reveal, true);
  const picked = reduceView(s, { id: "debugger/selected", data: { seq: 2, fromLog: true } });
  assertEquals([picked?.selected, picked?.reveal], [2, false]);
  // Same step, picked elsewhere (a cause link, the trace): now reveal it.
  const elsewhere = reduceView(picked as ViewState, { id: "debugger/selected", data: { seq: 2 } });
  assertEquals([elsewhere?.selected, elsewhere?.reveal], [2, true]);
  // Moving the cursor (selection back to following) reveals.
  const travel = reduceView(picked as ViewState, { id: "debugger/selected", data: { seq: null } });
  assertEquals([travel?.selected, travel?.reveal], [null, true]);
});

Deno.test("isAtBottom: at the end, a rounding error off it, or with nothing to scroll", () => {
  const at = (scrollTop: number, scrollHeight = 300) =>
    isAtBottom({ scrollTop, clientHeight: 100, scrollHeight });
  assertEquals(at(200), true);
  assertEquals(at(199.4), true);
  assertEquals(at(0, 100), true);
  assertEquals(at(190), false);
  assertEquals(at(0), false);
});

Deno.test("revealScroll scrolls only when the row is not fully in view", () => {
  // View shows content 100..200.
  assertEquals(revealScroll(120, 20, 100, 100), undefined);
  assertEquals(revealScroll(100, 20, 100, 100), undefined);
  assertEquals(revealScroll(180, 20, 100, 100), undefined);
  // Above: its top lands at the view's top.
  assertEquals(revealScroll(40, 20, 100, 100), 40);
  assertEquals(revealScroll(90, 20, 100, 100), 90);
  // Below: its bottom lands at the view's bottom.
  assertEquals(revealScroll(190, 20, 100, 100), 110);
  assertEquals(revealScroll(500, 20, 100, 100), 420);
  // Taller than the view: its top.
  assertEquals(revealScroll(300, 150, 100, 100), 300);
});

Deno.test("the log/inspector split: clamping, columns, stored width", () => {
  assertEquals(clampLogWidth(100, 1200), 240);
  assertEquals(clampLogWidth(1100, 1200), 920);
  assertEquals(clampLogWidth(500.6, 1200), 501);
  // Too narrow for both minimums: the log keeps its own.
  assertEquals(clampLogWidth(400, 400), 240);
  // The default keeps the inspector's 0 minimum so wide content can't move the split.
  assertEquals(splitColumns(null), "minmax(320px, 44%) minmax(0, 1fr)");
  assertEquals(splitColumns(500), "minmax(240px, min(500px, 100% - 280px)) minmax(0, 1fr)");
  assertEquals(parseLogWidth("480"), 480);
  for (const raw of [null, "", "abc", "-5", "0", "Infinity"])
    assertEquals(parseLogWidth(raw), null);
  // Setting the same width is a no-op.
  const s = { ...makeViewState(), logWidth: 480 };
  assertEquals(reduceView(s, { id: "debugger/logWidthSet", data: { width: 480 } }), undefined);
  assertEquals(
    reduceView(s, { id: "debugger/logWidthSet", data: { width: null } })?.logWidth,
    null,
  );
});

Deno.test({
  name: "<katha-debugger> loads as a devtool, renders the log and inspector, and dispatches",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const devtools = makeDebugger();
      const app = yield* makeStore(
        devtools.instrument({ initialState: { count: 0 }, reduce, process: () => Effect.void }),
      );
      app.handle.put({ id: "inc" });
      app.handle.put({ id: "dec" });
      yield* settle(() => devtools.handle.getState().steps.length === 2);

      const el = (yield* Effect.promise(async () =>
        devtools.load(),
      )) as import("../../src/devtools/debugger-element.ts").KathaDebugger;
      assertEquals(el.tagName, "KATHA-DEBUGGER");
      assertEquals(el.handle, devtools.handle);
      el.active = true;
      document.body.appendChild(el);
      yield* Effect.promise(() => el.updateComplete);
      yield* settle(() => (el.shadowRoot?.querySelectorAll(".row").length ?? 0) === 2);

      const root = el.shadowRoot as ShadowRoot;
      const labels = [...root.querySelectorAll(".row .label")].map((n) => n.textContent);
      assertEquals(labels, ["inc", "dec"]);
      assertEquals(root.querySelector(".insp-head .label")?.textContent, "dec");
      assert(root.querySelector(".badge.live"));

      // The dispatch box puts into the app's store, which the debugger found
      // through its instrument.
      const text = '{ "id": "inc" }';
      devtools.handle.dispatch({ id: "debugger/dispatchTextSet", data: { text } });
      yield* settle(() => devtools.handle.getState().view.dispatchText === text);
      root.querySelector<HTMLButtonElement>("form.dispatch button")?.click();
      yield* settle(() => app.handle.getState().count === 1);
      assertEquals(devtools.handle.getState().steps.map(stepLabel).at(-1), "inc");

      // The tab stops the debugger's playback when it goes off screen…
      const playing = () => devtools.handle.getState().playing;
      devtools.handle.put({ id: "debugger/playStarted" });
      yield* settle(playing);
      el.active = false;
      yield* settle(() => !playing());
      // …and when it is unmounted.
      el.active = true;
      devtools.handle.put({ id: "debugger/playStarted" });
      yield* settle(playing);
      el.remove();
      yield* settle(() => !playing());
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "<katha-debugger> follows its store again after it is moved or put back, and not in between",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const devtools = makeDebugger();
      const app = yield* makeStore(
        devtools.instrument({ initialState: { count: 0 }, reduce, process: () => Effect.void }),
      );
      const el = (yield* Effect.promise(async () =>
        devtools.load(),
      )) as import("../../src/devtools/debugger-element.ts").KathaDebugger;
      let listeners = 0;
      el.handle = {
        ...devtools.handle,
        subscribe: (fn) => {
          listeners++;
          const off = devtools.handle.subscribe(fn);
          return () => {
            listeners--;
            off();
          };
        },
      };
      document.body.append(el);
      const rows = () => el.shadowRoot?.querySelectorAll(".row").length;
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => rows() === 1);

      // Moved: removed and added back at once.
      const elsewhere = document.createElement("div");
      document.body.append(elsewhere);
      elsewhere.append(el);
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => rows() === 2);
      assertEquals(listeners, 1);

      // Out of the page, an update doesn't subscribe it.
      el.remove();
      el.active = true;
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(listeners, 0);

      // Put back, it shows what it missed, then what comes next.
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => devtools.handle.getState().steps.length === 3);
      document.body.append(el);
      yield* settle(() => rows() === 3);
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => rows() === 4);
      assertEquals(listeners, 1);
      el.remove();
      elsewhere.remove();
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "<katha-debugger> rewinds whole when its debugger is debugged",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => import("../../src/devtools/debugger-element.ts"));
      const debuggerForDebugger = makeDebugger();
      const appDebugger = makeDebugger({ instrumentSelf: debuggerForDebugger.instrument });
      const app = yield* makeStore(
        appDebugger.instrument({ initialState: { count: 0 }, reduce, process: () => Effect.void }),
      );
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => appDebugger.handle.getState().steps.length === 1);
      const el = document.createElement(
        "katha-debugger",
      ) as import("../../src/devtools/debugger-element.ts").KathaDebugger;
      el.active = true;
      el.handle = appDebugger.handle;
      document.body.appendChild(el);

      const root = el.shadowRoot as ShadowRoot;
      const history = () => debuggerForDebugger.handle.getState().steps;
      const tab = () => root.querySelector(".tab.active")?.textContent;
      const pick = (label: string) =>
        [...root.querySelectorAll<HTMLElement>(".tab")]
          .find((b) => b.textContent === label)
          ?.click();
      yield* settle(() => tab() === "Action");
      pick("State");
      yield* settle(() => tab() === "State");
      app.handle.dispatch({ id: "inc" });
      yield* settle(() => root.querySelectorAll(".row").length === 2);
      pick("Diff");
      yield* settle(() => tab() === "Diff" && history().length === 4);

      const back = () =>
        debuggerForDebugger.handle.dispatch({ id: "debugger/stepped", data: { by: -1 } });
      back();
      yield* settle(() => tab() === "State" && root.querySelectorAll(".row").length === 2);
      back();
      yield* settle(() => tab() === "State" && root.querySelectorAll(".row").length === 1);
      // Any feedback loop would show itself as recorded steps.
      yield* Effect.sleep(50);
      assertEquals(history().length, 4);
      el.remove();
    }).pipe(Effect.scoped, Effect.runPromise),
});

const makeRun = (
  id: number,
  startedAt: number,
  endedAt: number | undefined,
  status: HandlerRun["status"],
): HandlerRun => ({
  id,
  kind: "takeLatest",
  trigger: { id: "inc" },
  triggerSeq: id,
  status,
  startedAt,
  ...(endedAt !== undefined && { endedAt }),
});

Deno.test("handler runs: counts, durations and timeline lanes", () => {
  const runs = [
    makeRun(1, 0, 50, "interrupted"),
    makeRun(2, 40, 100, "completed"),
    makeRun(3, 60, undefined, "running"),
    makeRun(4, 120, 120, "dropped"),
  ];
  assertEquals(statusCounts(runs), { interrupted: 1, completed: 1, running: 1, dropped: 1 });
  assertEquals(runDuration(runs[0], 999), 50);
  assertEquals(runDuration(runs[2], 160), 100);
  assertEquals(runName(runs[0]), "takeLatest");
  assertEquals(runName({ ...runs[0], kind: "query", label: "user:1" }), "query user:1");
  const bars = layoutRuns(runs, 0, 200).map((b) => [b.run.id, b.lane, b.left, b.width]);
  // #2 overlaps #1 so takes lane 1; #3 starts after #1 ended; #4 after #2.
  assertEquals(bars, [
    [1, 0, 0, 0.25],
    [2, 1, 0.2, 0.3],
    [3, 0, 0.3, 0.7],
    [4, 1, 0.6, 0],
  ]);
  const h = makeHistory();
  assertEquals(timeWindow(h, runs), { t0: 0, t1: 3000 });
  assertEquals(timeWindow(makeDebuggerState<State, TestAction>({ count: 0 }), []), undefined);
});
