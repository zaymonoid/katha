/** The store of the quick start, which the page also runs. */

import type { Process, Reducer, Store } from "@zaymonoid/katha";
import { combinators, createStoreRef, makeStore } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { type Board, glider, nextBoard, type Position, toggleCell } from "./board";

// --- State and actions -------------------------------------------------------

type State = { board: Board; stepMs: number };
type Action =
  | { id: "life/play" }
  | { id: "life/pause" }
  | { id: "life/step" }
  | { id: "life/toggleCell"; data: Position }
  | { id: "life/setStepMs"; data: number };

const initialState: State = { board: glider, stepMs: 300 };

// --- Reducer -----------------------------------------------------------------

const reduce: Reducer<State, Action> = (state, action) => {
  switch (action.id) {
    case "life/step":
      return { ...state, board: nextBoard(state.board) };
    case "life/toggleCell":
      return { ...state, board: toggleCell(state.board, action.data) };
    case "life/setStepMs":
      return { ...state, stepMs: action.data };
    default:
      return undefined; // no change
  }
};

// --- Processes ---------------------------------------------------------------

const { takeLatest } = combinators<State, Action>();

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
