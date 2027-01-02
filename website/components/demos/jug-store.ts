/**
 * The store behind the optimistic update demo: one query, one mutation and a fake server. The demo
 * shows katha's own state, and the log records actions as the store publishes them.
 */
import {
  type ActionsOf,
  combinators,
  combineReducers,
  type Process,
  type StateOf,
  type StoreConfig,
} from "@zaymonoid/katha";
import {
  defineMutation,
  defineQuery,
  initialQueriesState,
  MutationActionId,
  makeRestoredState,
  type OverlayIntent,
  QueryActionId,
  type QueryState,
  queriesReducer,
} from "@zaymonoid/katha/query";
import { Context, Data, Effect } from "effect";

export type Outcome = "succeed" | "fail" | "slow";
export type Drop = { readonly pebble: number; readonly outcome: Outcome };
type Jug = readonly number[];

class JugError extends Data.TaggedError("JugError")<{ readonly message: string }> {}

/** How long the fake server takes, in milliseconds. */
const delays: Record<Outcome, number> = { succeed: 1500, fail: 1500, slow: 4500 };
const fetchDelay = 1000;

class JugServer extends Context.Service<
  JugServer,
  {
    readonly fetchJug: Effect.Effect<Jug>;
    readonly dropPebble: (drop: Drop) => Effect.Effect<void, JugError>;
  }
>()("JugServer") {}

const firstPebbles: Jug = [1, 2, 3];

/** A server with its own jug, so each demo on a page starts with the same pebbles. */
const makeJugServer = (): JugServer["Service"] => {
  let pebbles = firstPebbles;
  return {
    fetchJug: Effect.sync(() => pebbles).pipe(Effect.delay(fetchDelay)),
    dropPebble: ({ pebble, outcome }) =>
      Effect.gen(function* () {
        yield* Effect.sleep(delays[outcome]);
        if (outcome === "fail") {
          return yield* new JugError({ message: `pebble ${pebble} missed the jug` });
        }
        pebbles = [...pebbles, pebble];
      }),
  };
};

/** One line of the log. `discarded` marks a response that katha did not write to the cache. */
export type LogEntry = {
  readonly at: number;
  readonly action: string;
  readonly note: string;
  readonly discarded: boolean;
};
type LogAction = { readonly id: "demo/log"; readonly data: LogEntry };

const maxLog = 200;

const reduce = combineReducers({
  queries: queriesReducer,
  log: (state: readonly LogEntry[], action: LogAction): readonly LogEntry[] | undefined =>
    action.id === "demo/log" ? [...state, action.data].slice(-maxLog) : undefined,
});

export type JugState = StateOf<typeof reduce>;
export type JugAction = ActionsOf<typeof reduce>;

export const jugQuery = defineQuery("demo/jug", (_: JugState) => ({
  key: "jug",
  fetch: Effect.gen(function* () {
    const server = yield* JugServer;
    return yield* server.fetchJug;
  }),
}));

export const dropPebble = defineMutation("demo/dropPebble", {
  query: jugQuery,
  run: (drop: Drop) =>
    Effect.gen(function* () {
      const server = yield* JugServer;
      yield* server.dropPebble(drop);
    }),
  optimistic: (jug, drop) => [...jug, drop.pebble],
});

/** The cached entry, without optimistic changes. */
export const cachedJug = (state: JugState): QueryState<Jug> | undefined =>
  state.queries.cache[jugQuery.name]?.jug as QueryState<Jug> | undefined;

export const openIntents = (state: JugState): readonly OverlayIntent[] => state.queries.overlays;

export const pebbleOf = (intent: OverlayIntent): number => (intent.variables as Drop).pebble;

const list = (pebbles: Jug) => (pebbles.length === 0 ? "nothing" : pebbles.join(", "));

const { takeEvery } = combinators<JugState, JugAction>();

/** Describe each action from its own content and the state it produced. */
const makeLogProcess = (now: () => number) => {
  const pebbles = new Map<string, number>();
  return takeEvery(
    [
      MutationActionId.started,
      MutationActionId.success,
      MutationActionId.error,
      QueryActionId.started,
      QueryActionId.success,
    ],
    (action, ctx, state) => {
      const entry = (note: string, discarded = false) =>
        ctx.put({
          id: "demo/log",
          data: {
            at: now(),
            action: action.id.replace(/^katha\/(query\/(?=mutation\/))?/, ""),
            note,
            discarded,
          },
        });
      switch (action.id) {
        case MutationActionId.started: {
          const { pebble } = action.data.variables as Drop;
          pebbles.set(action.data.intentId, pebble);
          return entry(`pebble ${pebble}`);
        }
        case MutationActionId.success:
          return entry(`pebble ${pebbles.get(action.data.intentId)}`);
        case MutationActionId.error:
          return entry(action.data.error);
        case QueryActionId.started:
          return entry("jug");
        case QueryActionId.success: {
          const discarded = cachedJug(state)?.dataUpdatedAt !== action.data.dataUpdatedAt;
          const result = list(action.data.result as Jug);
          return entry(discarded ? `${result} (discarded)` : result, discarded);
        }
      }
    },
  );
};

export const makeJug = () => {
  const startedAt = performance.now();
  let count = firstPebbles.length;
  /** Drop the pebble with the next number. */
  const nextDrop = (outcome: Outcome) => {
    count += 1;
    return dropPebble.makeAction({ pebble: count, outcome });
  };

  const rootProcess: Process<JugState, JugAction> = (ctx) =>
    Effect.gen(function* () {
      yield* makeLogProcess(() => performance.now() - startedAt)(ctx);
      yield* jugQuery.process(ctx);
      yield* dropPebble.process(ctx);
    }).pipe(Effect.provideService(JugServer, makeJugServer()));

  const config: StoreConfig<JugState, JugAction, never> = {
    initialState: { queries: initialQueriesState, log: [] },
    reduce,
    process: rootProcess,
    restore: makeRestoredState,
  };
  return { config, nextDrop };
};
