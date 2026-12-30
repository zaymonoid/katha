/** The store of the quick start, which the page also runs. */

import type { Process, Reducer, Store } from "@zaymonoid/katha";
import { combinators, createStoreRef, makeStore } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { type Board, type Cell, glider, nextBoard, setCell } from "./board";

// --- State and actions -------------------------------------------------------

type State = { board: Board; playing: boolean; stepMs: number };
type Action =
  | { id: "life/play" }
  | { id: "life/pause" }
  | { id: "life/step" }
  | { id: "life/setCell"; data: Cell }
  | { id: "life/setStepMs"; data: number };

const initialState: State = { board: glider, playing: false, stepMs: 50 };

// --- Reducer -----------------------------------------------------------------

const reduce: Reducer<State, Action> = (state, action) => {
  switch (action.id) {
    case "life/play":
      return { ...state, playing: true };
    case "life/pause":
      return { ...state, playing: false };
    case "life/step":
      return { ...state, board: nextBoard(state.board) };
    case "life/setCell":
      return { ...state, board: setCell(state.board, action.data) };
    case "life/setStepMs":
      return { ...state, stepMs: action.data };
    default:
      return undefined; // no change
  }
};

// --- Processes ---------------------------------------------------------------

// Usually defined once per store and imported by each feature, so that every handler is typed.
export const { takeEvery, takeLatest, takeLeading, debounce } = combinators<State, Action>();

const clock = takeLatest(["life/play", "life/pause"], (action, ctx) =>
  Effect.gen(function* () {
    if (action.id === "life/pause") return;
    while (true) {
      const { stepMs } = yield* ctx.select();
      yield* Effect.sleep(stepMs);
      yield* ctx.put({ id: "life/step" });
    }
  }),
);

const rootProcess: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* clock(ctx);
    // start more processes here
  });

// --- Store -------------------------------------------------------------------

class LifeStore extends Context.Service<LifeStore, Store<State, Action>>()("LifeStore") {}

const LifeStoreLive = Layer.effect(
  LifeStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

// --- Store ref ---------------------------------------------------------------

export const { ref: store, attach } = createStoreRef<State, Action>(initialState);

const runtime = ManagedRuntime.make(LifeStoreLive);
runtime
  .runPromise(LifeStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
