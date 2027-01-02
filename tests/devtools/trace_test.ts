/// <reference lib="deno.ns" />

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { Cause, Effect, Exit, Scope } from "effect";
import { combinators } from "../../src/combinators.ts";
import {
  type DebuggerAction,
  type DebuggerState,
  effectsOf,
  type HandlerEvent,
  handlerRuns,
  handlersOf,
  makeDebugger,
  makeDebuggerReducer,
  makeDebuggerState,
  runError,
  withHandlerTracer,
} from "../../src/debugger.ts";
import { makeStore } from "../../src/makeStore.ts";
import type { Action, Process } from "../../src/types.ts";
import { captureLogs, letProcessSubscribe, settle } from "../test-helpers.ts";

type State = { readonly log: readonly string[] };
type Act =
  | { readonly id: "a" }
  | { readonly id: "b" }
  | { readonly id: "c" }
  | { readonly id: "search"; readonly q: string }
  | { readonly id: "results"; readonly q: string }
  | { readonly id: "boom" };

const reduce = (s: State, a: Act): State => ({
  log: [...s.log, "q" in a ? `${a.id}:${a.q}` : a.id],
});

const { takeEvery, takeLatest, takeLeading, debounce } = combinators<State, Act>();

const setup = <R>(process: Process<State, Act, R>) =>
  Effect.gen(function* () {
    const devtools = makeDebugger({ now: () => 0 });
    const store = yield* makeStore(
      devtools.instrument({ initialState: { log: [] } as State, reduce, process }),
    );
    yield* letProcessSubscribe;
    return { dbg: devtools.handle, app: store.handle };
  });

const all =
  <R>(...ps: Process<State, Act, R>[]): Process<State, Act, R> =>
  (ctx) =>
    Effect.forEach(ps, (p) => p(ctx), { discard: true });

/** `[action id, cause action id]` for each recorded step. */
const causes = <S, A extends Action>(h: DebuggerState<S, A>) =>
  h.steps.map((s) => {
    if (s.kind !== "action") return [s.label, undefined];
    const cause = h.steps.find((c) => c.seq === s.cause);
    return [s.action.id, cause?.kind === "action" ? cause.action.id : undefined];
  });

const allSettled = <S, A extends Action>(h: DebuggerState<S, A>, n: number) => {
  const runs = handlerRuns(h);
  return runs.length === n && runs.every((r) => r.status !== "running");
};

// ---------------------------------------------------------------------------
// Pure model
// ---------------------------------------------------------------------------

Deno.test("handler events build runs and link them to their trigger", () => {
  const r = makeDebuggerReducer<State, Act>(reduce);
  const a: Act = { id: "a" };
  const b: Act = { id: "a" };
  const run = (h: DebuggerState<State, Act>, ...xs: DebuggerAction<State, Act>[]) =>
    xs.reduce((s, x) => r(s, x) ?? s, h);
  const ev = (event: HandlerEvent, at = 1): DebuggerAction<State, Act> => ({
    id: "debugger/handler",
    data: { event, at },
  });
  const rec = (action: Act): DebuggerAction<State, Act> => ({
    id: "debugger/recorded",
    data: { action, state: { log: [] }, at: 0, source: "handle" },
  });

  const h = run(
    makeDebuggerState<State, Act>({ log: [] }),
    rec(a),
    ev({ type: "started", id: 1, kind: "takeLatest", trigger: a }, 1),
    // Started before its trigger was recorded: linked once it is.
    ev({ type: "started", id: 2, kind: "takeLatest", trigger: b }, 2),
    ev({ type: "ended", id: 1, outcome: "interrupted" }, 3),
    rec(b),
    ev({ type: "ended", id: 2, outcome: "completed" }, 4),
    ev({ type: "dropped", id: 3, kind: "takeLeading", trigger: a }, 5),
  );
  assertEquals(
    handlerRuns(h).map((x) => [x.id, x.kind, x.triggerSeq, x.status, x.startedAt, x.endedAt]),
    [
      [1, "takeLatest", 1, "interrupted", 1, 3],
      [2, "takeLatest", 2, "completed", 2, 4],
      [3, "takeLeading", 1, "dropped", 5, 5],
    ],
  );
  assertEquals(
    handlersOf(h, 1).map((x) => x.id),
    [1, 3],
  );
  // Ending an unknown run is a no-op.
  assertEquals(r(h, ev({ type: "ended", id: 99, outcome: "failed" })), undefined);
});

Deno.test("handler runs are capped at maxAge, oldest finished first", () => {
  const r = makeDebuggerReducer<State, Act>(reduce);
  const a: Act = { id: "a" };
  let h = makeDebuggerState<State, Act>({ log: [] }, 2);
  const put = (event: HandlerEvent) => {
    h = r(h, { id: "debugger/handler", data: { event, at: 0 } }) ?? h;
  };
  put({ type: "started", id: 1, kind: "takeEvery", trigger: a }); // stays running
  put({ type: "dropped", id: 2, kind: "takeEvery", trigger: a });
  put({ type: "dropped", id: 3, kind: "takeEvery", trigger: a });
  assertEquals(
    handlerRuns(h).map((x) => x.id),
    [1, 3],
  );
});

// ---------------------------------------------------------------------------
// Causality through the combinators
// ---------------------------------------------------------------------------

Deno.test("takeEvery links a two-hop chain: a → b → c", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(
      all(
        takeEvery(["a"], (_, ctx) => ctx.put({ id: "b" })),
        // Put from a fiber the handler forks: still caused by b.
        takeEvery(["b"], (_, ctx) => Effect.asVoid(Effect.forkScoped(ctx.put({ id: "c" })))),
      ),
    );
    app.put({ id: "a" });
    yield* settle(() => dbg.getState().steps.length === 3 && allSettled(dbg.getState(), 2));
    const h = dbg.getState();
    assertEquals(causes(h), [
      ["a", undefined],
      ["b", "a"],
      ["c", "b"],
    ]);
    const [a, b, c] = h.steps.map((s) => s.seq);
    assertEquals(effectsOf(h, a), [b, c]);
    assertEquals(
      handlerRuns(h).map((x) => [x.kind, x.triggerSeq, x.status]),
      [
        ["takeEvery", a, "completed"],
        ["takeEvery", b, "completed"],
      ],
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("takeLatest: a search typed three times — two interrupted, one completed", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(
      takeLatest(["search"], (action, ctx) =>
        Effect.andThen(Effect.sleep("20 millis"), ctx.put({ id: "results", q: action.q })),
      ),
    );
    app.put({ id: "search", q: "k" });
    app.put({ id: "search", q: "ka" });
    app.put({ id: "search", q: "kat" });
    yield* settle(() => dbg.getState().steps.length === 4 && allSettled(dbg.getState(), 3));
    const h = dbg.getState();
    assertEquals(h.steps.length, 4);
    const [s1, s2, s3, results] = h.steps;
    assertEquals(results.kind === "action" && [results.action as Act, results.cause], [
      { id: "results", q: "kat" },
      s3.seq,
    ]);
    assertEquals(
      handlerRuns(h).map((x) => [x.kind, x.triggerSeq, x.status]),
      [
        ["takeLatest", s1.seq, "interrupted"],
        ["takeLatest", s2.seq, "interrupted"],
        ["takeLatest", s3.seq, "completed"],
      ],
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("takeLeading reports a trigger dropped while busy", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(
      takeLeading(["a"], (_, ctx) =>
        Effect.andThen(Effect.sleep("20 millis"), ctx.put({ id: "b" })),
      ),
    );
    app.put({ id: "a" });
    app.put({ id: "a" });
    yield* settle(() => dbg.getState().steps.length === 3 && allSettled(dbg.getState(), 2));
    const h = dbg.getState();
    assertEquals(causes(h), [
      ["a", undefined],
      ["a", undefined],
      ["b", "a"],
    ]);
    const [a1, a2, b] = h.steps;
    assertEquals(b.kind === "action" && b.cause, a1.seq);
    assertEquals(
      handlerRuns(h).map((x) => [x.kind, x.triggerSeq, x.status]),
      [
        ["takeLeading", a1.seq, "completed"],
        ["takeLeading", a2.seq, "dropped"],
      ],
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("debounce drops superseded triggers and links the put to the last", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(
      debounce("20 millis", ["search"], (action, ctx) => ctx.put({ id: "results", q: action.q })),
    );
    app.put({ id: "search", q: "k" });
    app.put({ id: "search", q: "ka" });
    app.put({ id: "search", q: "kat" });
    yield* settle(() => dbg.getState().steps.length === 4 && allSettled(dbg.getState(), 3));
    const h = dbg.getState();
    const [s1, s2, s3, results] = h.steps;
    assertEquals(results.kind === "action" && results.cause, s3.seq);
    assertEquals(
      handlerRuns(h)
        .map((x) => [x.kind, x.triggerSeq, x.status])
        .sort((x, y) => Number(x[1]) - Number(y[1])),
      [
        ["debounce", s1.seq, "dropped"],
        ["debounce", s2.seq, "dropped"],
        ["debounce", s3.seq, "completed"],
      ],
    );
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("a handler that completes or is interrupted carries no cause", () =>
  Effect.gen(function* () {
    const { dbg, app } = yield* setup(takeEvery(["c"], () => Effect.void));
    app.put({ id: "c" });
    yield* settle(() => allSettled(dbg.getState(), 1));
    const [run] = handlerRuns(dbg.getState());
    assertEquals([run.status, run.cause, runError(run)], ["completed", undefined, undefined]);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("a handler that fails is reported failed", () => {
  const logs = captureLogs();
  return Effect.gen(function* () {
    const { dbg, app } = yield* setup(takeEvery(["boom"], () => Effect.die("kaboom")));
    app.put({ id: "boom" });
    yield* settle(() => allSettled(dbg.getState(), 1));
    assertEquals(
      handlerRuns(dbg.getState()).map((x) => x.status),
      ["failed"],
    );
    // The raw cause is kept on the run, and renders with its message.
    const [run] = handlerRuns(dbg.getState());
    assert(run.cause !== undefined && Cause.hasDies(run.cause));
    assertStringIncludes(runError(run) ?? "", "kaboom");
    assertEquals(logs.matching("takeEvery handler for boom failed").length, 1);
  }).pipe(Effect.scoped, Effect.provide(logs.layer), Effect.runPromise);
});

// ---------------------------------------------------------------------------
// The tracer contract, without the debugger
// ---------------------------------------------------------------------------

Deno.test("closing the store's scope reports running handlers interrupted", () =>
  Effect.gen(function* () {
    const events: HandlerEvent[] = [];
    let id = 0;
    const tracer = { nextId: () => ++id, emit: (e: HandlerEvent) => void events.push(e) };
    const scope = yield* Scope.make();
    const store = yield* makeStore<State, Act, never>({
      initialState: { log: [] },
      reduce,
      process: (ctx) => takeEvery(["a"], () => Effect.never)(ctx).pipe(withHandlerTracer(tracer)),
    }).pipe(Scope.provide(scope));
    yield* letProcessSubscribe;
    store.handle.put({ id: "a" });
    yield* settle(() => events.length === 1);
    yield* Scope.close(scope, Exit.void);
    assertEquals(
      events.map((e) => [e.type, e.type === "ended" ? e.outcome : e.kind]),
      [
        ["started", "takeEvery"],
        ["ended", "interrupted"],
      ],
    );
  }).pipe(Effect.runPromise));

Deno.test("without a tracer, combinators still link causes but report nothing", () =>
  Effect.gen(function* () {
    // A plain store: nothing to report to, and nothing breaks.
    const store = yield* makeStore<State, Act, never>({
      initialState: { log: [] },
      reduce,
      process: takeLatest(["a"], (_, ctx) => ctx.put({ id: "b" })),
    });
    yield* letProcessSubscribe;
    store.handle.put({ id: "a" });
    yield* settle(() => store.handle.getState().log.length === 2);
    assertEquals(store.handle.getState().log, ["a", "b"]);
  }).pipe(Effect.scoped, Effect.runPromise));
