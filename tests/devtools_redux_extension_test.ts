/// <reference lib="deno.ns" />

import { assert, assertEquals } from "@std/assert";
import { Effect, PubSub } from "effect";
import {
  connectReduxDevtools,
  type DevtoolsAction,
  type DevtoolsState,
  type ExtensionMessage,
  fromExtensionMessage,
  fromLiftedState,
  fromReduxAction,
  type LiftedState,
  makeDevtools,
  makeDevtoolsReducer,
  makeDevtoolsState,
  parseActionString,
  planSync,
  type ReduxAction,
  type ReduxDevtoolsExtension,
  seqOfActionId,
  toLiftedState,
  toReduxAction,
  visibleState,
  withTrigger,
} from "../src/devtools.ts";
import { makeStore } from "../src/makeStore.ts";
import { reduce, type State, settle, type TestAction } from "./test-helpers.ts";

type H = DevtoolsState<State, TestAction>;
type DA = DevtoolsAction<State, TestAction>;

const step = makeDevtoolsReducer<State, TestAction>(reduce);
const run = (h: H, ...actions: DA[]): H => actions.reduce((acc, a) => step(acc, a) ?? acc, h);
const live = (h: H, ...actions: TestAction[]): H =>
  actions.reduce(
    (acc, action) =>
      run(acc, {
        id: "devtools/recorded",
        data: { action, state: reduce(visibleState(acc), action), at: 7, source: "handle" },
      }),
    h,
  );
const fresh = (maxAge?: number) => makeDevtoolsState<State, TestAction>({ count: 0 }, maxAge);
const inc: TestAction = { id: "inc" };

// ---------------------------------------------------------------------------
// Pure translation
// ---------------------------------------------------------------------------

Deno.test("katha actions show as {type} with seq, source and cause", () => {
  const h = run(fresh(), {
    id: "devtools/recorded",
    data: { action: inc, state: { count: 1 }, at: 0, source: "handle" },
  });
  const h2 = run(h, {
    id: "devtools/recorded",
    data: { action: { id: "dec" }, state: { count: 0 }, at: 0, source: "process", trigger: inc },
  });
  assertEquals(toReduxAction(h2.steps[1]), {
    type: "dec",
    katha: { seq: 2, source: "process", cause: 1 },
  });
  assertEquals(fromReduxAction(toReduxAction(h2.steps[1])), { id: "dec" });
});

Deno.test("lifted state keys actions by seq, with the base at id 0", () => {
  const h = run(live(fresh(), inc, inc, inc), { id: "devtools/jumped", data: { seq: 2 } });
  const lifted = toLiftedState(h);
  assertEquals(lifted.stagedActionIds, [0, 1, 2, 3]);
  assertEquals(lifted.nextActionId, 4);
  assertEquals(lifted.actionsById[2].action.type, "inc");
  assertEquals(
    lifted.computedStates.map((c) => c.state.count),
    [0, 1, 2, 3],
  );
  assertEquals(lifted.currentStateIndex, 2);
  assertEquals(lifted.committedState, { count: 0 });
});

Deno.test("plain recording is sent as actions; edits resend the lifted state", () => {
  const a = live(fresh(), inc);
  const b = live(a, inc, inc);
  const out = planSync(a, b);
  assertEquals(
    out.map((o) => o.kind === "action" && [o.action.type, o.state.count]),
    [
      ["inc", 2],
      ["inc", 3],
    ],
  );
  assertEquals(planSync(b, b), []);

  const toggled = run(b, { id: "devtools/skipToggled", data: { seq: 1 } });
  assertEquals(
    planSync(b, toggled).map((o) => o.kind),
    ["lifted"],
  );
  // A commit folds every step into the base — not an empty append.
  const committed = run(b, { id: "devtools/committed" });
  assertEquals(
    planSync(b, committed).map((o) => o.kind),
    ["lifted"],
  );
  const jumped = run(b, { id: "devtools/jumped", data: { seq: 1 } });
  assertEquals(
    planSync(b, jumped).map((o) => o.kind),
    ["lifted"],
  );
});

Deno.test("an append that trims the oldest step is still an append", () => {
  const a = live(fresh(2), inc, inc);
  const b = live(a, inc);
  assertEquals(b.steps.length, 2);
  assertEquals(
    planSync(a, b).map((o) => o.kind === "action" && o.action.katha),
    [{ seq: 3, source: "handle" }],
  );
});

Deno.test("while paused only the collapsed tail moves, and nothing is sent", () => {
  const paused = run(live(fresh(), inc), {
    id: "devtools/recordingSet",
    data: { recording: false },
  });
  const once = live(paused, inc);
  const twice = live(once, inc);
  assertEquals(planSync(paused, once), []);
  assertEquals(planSync(once, twice), []);
  const resumed = run(twice, { id: "devtools/recordingSet", data: { recording: true } });
  const out = planSync(twice, resumed);
  assertEquals(out.length, 1);
  assert(out[0].kind === "lifted" && !out[0].lifted.isPaused);
});

Deno.test("extension action ids map to seqs; @@INIT and unknown ids resync", () => {
  const h = live(fresh(), inc, inc);
  assertEquals(seqOfActionId(h, 2), 2);
  assertEquals(seqOfActionId(h, 0), undefined);
  assertEquals(seqOfActionId(h, 9), undefined);

  const dispatch = (payload: Record<string, unknown>) =>
    fromExtensionMessage(h, { type: "DISPATCH", payload });
  assertEquals(dispatch({ type: "JUMP_TO_ACTION", actionId: 1 }), {
    devtools: [{ id: "devtools/jumped", data: { seq: 1 } }],
    resync: false,
  });
  assertEquals(dispatch({ type: "JUMP_TO_STATE", index: 2 }).devtools, [
    { id: "devtools/jumped", data: { seq: 2 } },
  ]);
  assertEquals(dispatch({ type: "JUMP_TO_ACTION", actionId: 0 }), { devtools: [], resync: true });
  assertEquals(dispatch({ type: "TOGGLE_ACTION", id: 2 }).devtools, [
    { id: "devtools/skipToggled", data: { seq: 2 } },
  ]);
  assertEquals(dispatch({ type: "COMMIT" }).devtools, [{ id: "devtools/committed" }]);
  assertEquals(dispatch({ type: "ROLLBACK" }).devtools, [{ id: "devtools/reverted" }]);
  assertEquals(dispatch({ type: "PAUSE_RECORDING", status: true }).devtools, [
    { id: "devtools/recordingSet", data: { recording: false } },
  ]);
  assertEquals(dispatch({ type: "REORDER_ACTION", actionId: 2, beforeActionId: 1 }).resync, true);
  assertEquals(fromExtensionMessage(h, { type: "UPDATE" }).resync, true);
  assertEquals(fromExtensionMessage(h, { type: "ACTION", payload: "inc" }).app, { id: "inc" });
});

Deno.test("lifted state round-trips through import", () => {
  let h = live(fresh(), inc, inc, { id: "dec" });
  h = run(h, { id: "devtools/stateSet", data: { state: { count: 10 }, label: "edit", at: 0 } });
  h = live(h, inc);
  h = run(h, { id: "devtools/skipToggled", data: { seq: 2 } });
  // Through JSON, as the extension would export it.
  const exported = JSON.parse(JSON.stringify(toLiftedState(h)));
  const session = fromLiftedState<State, TestAction>(exported, { count: -1 });
  assert(session);
  const imported = run(fresh(), { id: "devtools/imported", data: session });
  assertEquals(imported.steps, h.steps);
  assertEquals(imported.skipped, [2]);
  assertEquals(imported.states, h.states);
  assertEquals(imported.nextSeq, h.nextSeq);
});

Deno.test("an array of actions imports as steps on the current base", () => {
  const session = fromLiftedState<State, TestAction>([{ type: "inc" }, { type: "inc" }], {
    count: 5,
  });
  assert(session);
  const h = run(fresh(), { id: "devtools/imported", data: session });
  assertEquals(visibleState(h), { count: 7 });
  assertEquals(h.base, { count: 5 });
});

Deno.test("parses dispatched action strings without eval", () => {
  assertEquals(parseActionString("inc"), { id: "inc" });
  assertEquals(parseActionString("'inc'"), { id: "inc" });
  assertEquals(parseActionString('{"type":"add","n":2}') as unknown, { id: "add", n: 2 });
  assertEquals(parseActionString('{"id":"add","n":2}') as unknown, { id: "add", n: 2 });
  assertEquals(parseActionString("{type: 'add'}"), undefined);
  assertEquals(parseActionString("  "), undefined);
});

// ---------------------------------------------------------------------------
// Round trip with a fake extension and a real instrumented store
// ---------------------------------------------------------------------------

/**
 * Enough of the extension to test against: assigns action ids the way its
 * monitor does (init resets to 1, a lifted state sets nextActionId, each
 * action takes the next), and keeps its view of the history.
 */
const makeFakeExtension = () => {
  const calls: { method: string; action?: ReduxAction | null; state?: unknown }[] = [];
  let listener: ((m: ExtensionMessage) => void) | undefined;
  let nextId = 1;
  let options: Record<string, unknown> | undefined;
  const view = { ids: [] as number[], lifted: undefined as LiftedState<State> | undefined };
  const extension: ReduxDevtoolsExtension = {
    connect(opts) {
      options = opts;
      return {
        init(state) {
          calls.push({ method: "init", state });
          nextId = 1;
          view.ids = [0];
        },
        send(action, state) {
          calls.push({ method: "send", action, state });
          if (action === null) {
            const lifted = state as LiftedState<State>;
            view.lifted = lifted;
            nextId = lifted.nextActionId;
            view.ids = [...lifted.stagedActionIds];
          } else {
            view.ids.push(nextId++);
          }
        },
        subscribe(fn) {
          listener = fn;
          return () => {
            listener = undefined;
          };
        },
        unsubscribe() {
          calls.push({ method: "unsubscribe" });
        },
        error(message) {
          calls.push({ method: "error", state: message });
        },
      };
    },
  };
  const emit = (message: ExtensionMessage) => listener?.(message);
  const dispatch = (payload: Record<string, unknown>) => emit({ type: "DISPATCH", payload });
  return { extension, calls, view, emit, dispatch, options: () => options };
};

const setup = Effect.gen(function* () {
  const devtools = makeDevtools<State, TestAction>({ now: () => 0 });
  const store = yield* makeStore(
    devtools.instrument<never>({
      initialState: { count: 0 },
      reduce,
      process: () => Effect.void,
    }),
  );
  const fake = makeFakeExtension();
  const disconnect = connectReduxDevtools(devtools.handle, {
    store: store.handle,
    extension: fake.extension,
    name: "test",
  });
  return { dbg: devtools.handle, app: store.handle, store, fake, disconnect };
});

Deno.test("bridge: recording, jump, toggle, commit and dispatch round-trip", () =>
  Effect.gen(function* () {
    const { dbg, app, fake, disconnect } = yield* setup;
    assertEquals(fake.calls[0], { method: "init", state: { count: 0 } });
    assertEquals(fake.options()?.name, "test");

    app.put(inc);
    app.put(inc);
    app.put(inc);
    yield* settle(() => fake.view.ids.length === 4);
    // The extension's ids are our seqs.
    assertEquals(
      fake.view.ids.slice(1),
      dbg.getState().steps.map((s) => s.seq),
    );
    const sent = fake.calls.filter((c) => c.method === "send" && c.action);
    assertEquals(sent.at(-1)?.action, { type: "inc", katha: { seq: 3, source: "handle" } });
    assertEquals(sent.at(-1)?.state, { count: 3 });

    // Jump with the id the extension assigned to the first action.
    fake.dispatch({ type: "JUMP_TO_ACTION", actionId: fake.view.ids[1] });
    yield* settle(() => app.getState().count === 1);
    yield* settle(() => fake.view.lifted?.currentStateIndex === 1);

    fake.dispatch({ type: "JUMP_TO_ACTION", actionId: fake.view.ids[3] });
    yield* settle(() => app.getState().count === 3);

    // Skip the second inc: the store refolds, the extension gets the new lifted state.
    fake.dispatch({ type: "TOGGLE_ACTION", id: fake.view.ids[2] });
    yield* settle(() => app.getState().count === 2);
    yield* settle(() => fake.view.lifted?.skippedActionIds.length === 1);
    assertEquals(fake.view.lifted?.computedStates.at(-1)?.state, { count: 2 });

    fake.dispatch({ type: "COMMIT" });
    yield* settle(() => fake.view.lifted?.committedState.count === 2);
    assertEquals(dbg.getState().steps, []);
    assertEquals(fake.view.ids, [0]);

    // Typed into the extension's dispatcher.
    fake.emit({ type: "ACTION", payload: '{"type":"inc"}' });
    yield* settle(() => app.getState().count === 3);
    yield* settle(() => fake.view.ids.length === 2);
    // Ids still line up after a commit.
    assertEquals(fake.view.ids[1], dbg.getState().steps[0].seq);

    disconnect();
    assert(fake.calls.some((c) => c.method === "unsubscribe"));
    const before = fake.calls.length;
    app.put(inc);
    yield* settle(() => app.getState().count === 4);
    assertEquals(fake.calls.length, before);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("bridge: pause collapses, import replaces history", () =>
  Effect.gen(function* () {
    const { dbg, app, fake } = yield* setup;
    fake.dispatch({ type: "PAUSE_RECORDING", status: true });
    yield* settle(() => fake.view.lifted?.isPaused === true);
    app.put(inc);
    app.put(inc);
    yield* settle(() => app.getState().count === 2);
    fake.dispatch({ type: "PAUSE_RECORDING", status: false });
    yield* settle(() => fake.view.lifted?.isPaused === false);
    assertEquals(fake.view.lifted?.actionsById[1].action, {
      type: "@@katha/set",
      label: "paused",
      count: 2,
      katha: { seq: 1 },
    });

    // Import a session the extension exported earlier (JSON-shaped).
    const other = live(fresh(), inc, inc, inc, inc);
    const nextLiftedState = JSON.parse(JSON.stringify(toLiftedState(other)));
    fake.dispatch({ type: "IMPORT_STATE", nextLiftedState });
    yield* settle(() => app.getState().count === 4);
    assertEquals(dbg.getState().steps.length, 4);
    yield* settle(() => fake.view.lifted?.stagedActionIds.length === 5);
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("bridge: process puts carry their cause to the extension", () =>
  Effect.gen(function* () {
    const devtools = makeDevtools<State, TestAction>({ now: () => 0 });
    const store = yield* makeStore(
      devtools.instrument<never>({
        initialState: { count: 0 },
        reduce,
        process: (ctx) =>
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
      }),
    );
    const fake = makeFakeExtension();
    connectReduxDevtools(devtools.handle, { extension: fake.extension });
    yield* Effect.yieldNow;
    store.handle.put(inc);
    yield* settle(() => fake.view.ids.length === 3);
    const dec = fake.calls.filter((c) => c.action).at(-1)?.action;
    assertEquals(dec, { type: "dec", katha: { seq: 2, source: "process", cause: 1 } });

    // Without a store handle the dispatcher reports an error instead.
    fake.emit({ type: "ACTION", payload: "inc" });
    assert(fake.calls.some((c) => c.method === "error"));
  }).pipe(Effect.scoped, Effect.runPromise));

Deno.test("no extension: connecting is a no-op", () => {
  const devtools = makeDevtools<State, TestAction>();
  const disconnect = connectReduxDevtools(devtools.handle);
  disconnect();
});
