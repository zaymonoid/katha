/** The store of the quick start, which the page also runs. */

import type { ActionsOf, Process, Reducer, StateOf, Store } from "@zaymonoid/katha";
import { combinators, combineReducers, createStoreRef, makeStore } from "@zaymonoid/katha";
import { Context, Effect, Layer, ManagedRuntime, Schedule } from "effect";
import { type Board, type Cell, glider, nextBoard, setCell } from "./board";

// --- State and actions -------------------------------------------------------

type LifeState = { board: Board; playing: boolean; stepMs: number };
type LifeAction =
  | { id: "life/toggle" }
  | { id: "life/step" }
  | { id: "life/setCell"; data: Cell }
  | { id: "life/setStepMs"; data: number };

const initialLifeState: LifeState = { board: glider, playing: false, stepMs: 50 };

// --- Reducer -----------------------------------------------------------------

const lifeReducer: Reducer<LifeState, LifeAction> = (state, action) => {
  switch (action.id) {
    case "life/toggle":
      return { ...state, playing: !state.playing };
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

// --- Slices ------------------------------------------------------------------

// Each feature has its own slice, so a new feature leaves the existing code as it is.
const reduce = combineReducers({ life: lifeReducer });

type State = StateOf<typeof reduce>;
type Action = ActionsOf<typeof reduce>;

const initialState: State = { life: initialLifeState };

// --- Processes ---------------------------------------------------------------

// Usually defined once per store and imported by each feature, so that every handler is typed.
export const { takeEvery, takeLatest, takeLeading, debounce } = combinators<State, Action>();

const ticker = takeLatest(["life/toggle", "life/setStepMs"], (_action, ctx, { life }) =>
  Effect.gen(function* () {
    if (!life.playing) return;
    yield* Effect.schedule(ctx.put({ id: "life/step" }), Schedule.spaced(life.stepMs));
  }),
);

const rootProcess: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* ticker(ctx);
    // start more processes here
  });

// --- Store -------------------------------------------------------------------

class AppStore extends Context.Service<AppStore, Store<State, Action>>()("AppStore") {}

const AppStoreLive = Layer.effect(
  AppStore,
  makeStore({ initialState, reduce, process: rootProcess }),
);

// --- Store ref ---------------------------------------------------------------

export const { ref: store, attach } = createStoreRef<State, Action>(initialState);

const runtime = ManagedRuntime.make(AppStoreLive);
runtime
  .runPromise(AppStore)
  .then(attach)
  .catch((error) => console.error("Store failed to start", error));
