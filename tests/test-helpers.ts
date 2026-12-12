import { assertEquals } from "@std/assert";
import { Arbitrary, type Cause, Effect, Logger, Schema } from "effect";
import { deepEqual } from "fast-equals";
import { makeStore } from "../src/makeStore.ts";

export type State = { count: number };
export type Inc = { id: "inc" };
export type Dec = { id: "dec" };
export type Reset = { id: "reset" };
export type TestAction = Inc | Dec | Reset;

export const reduce = (s: State, a: TestAction): State => {
  switch (a.id) {
    case "inc":
      return { count: s.count + 1 };
    case "dec":
      return { count: s.count - 1 };
    case "reset":
      return { count: 0 };
  }
};

/** Yield to the scheduler until `predicate` returns true, or time out. */
export const settle = (predicate: () => boolean) =>
  Effect.gen(function* () {
    while (!predicate()) yield* Effect.yieldNow;
  }).pipe(Effect.timeout("500 millis"), Effect.orDie);

/**
 * Let the root process fiber reach its PubSub subscription.
 * Needed in tests because makeStore forks the root process — the subscribe
 * happens in a child fiber that must run before the test publishes actions.
 */
export const letProcessSubscribe = Effect.yieldNow.pipe(Effect.repeat({ times: 5 }));

export const noop = () => Effect.void;

/** One captured log line: the message parts joined, and the structured cause. */
export type LogEntry = { readonly message: string; readonly cause: Cause.Cause<unknown> };

/**
 * A logger that records instead of printing. Provide `layer` over the whole
 * test so the store's forked fibers inherit it; it replaces the default logger.
 */
export const captureLogs = () => {
  const entries: LogEntry[] = [];
  const layer = Logger.layer([
    Logger.make(({ message, cause }) => {
      entries.push({ message: (Array.isArray(message) ? message : [message]).join(" "), cause });
    }),
  ]);
  const matching = (text: string): LogEntry[] => entries.filter((e) => e.message.includes(text));
  return { entries, layer, matching };
};

// --- Selector model for the UI adapters' property tests ----------------------
//
// Shared by react_test.ts and lit_test.ts. Each run drives a real component
// through random steps — store writes, switches of the key the selector reads,
// and adapter-specific lifecycle events — and after every step checks a
// one-line model: the screen shows the committed key's slice of the current
// state, and a deep-equal selection keeps its reference. Seed is fixed for
// reproducibility; override with `PBT_SEED=<n>` to explore.

const seed = Number(Deno.env.get("PBT_SEED") ?? 1);
const options = { runs: 100, seed };

// --- Shared model -----------------------------------------------------------

export type PairKey = "a" | "b";
export type Pair = { readonly a: { readonly n: number }; readonly b: { readonly n: number } };
/** `bump` changes the slice; otherwise it is replaced by a deep-equal copy. */
export type PairWrite = { readonly id: "write"; readonly key: PairKey; readonly bump: boolean };

export const reducePair = (s: Pair, w: PairWrite): Pair => ({
  ...s,
  [w.key]: { n: s[w.key].n + (w.bump ? 1 : 0) },
});

export const makePairStore = makeStore<Pair, PairWrite, never>({
  initialState: { a: { n: 0 }, b: { n: 0 } },
  reduce: reducePair,
  process: () => Effect.void,
});

export const WriteStep = Schema.Literals(["bumpA", "bumpB", "touchA", "touchB"]);
export const KeyStep = Schema.Literals(["keyA", "keyB"]);

export const writeOf = (step: string): PairWrite | undefined => {
  const bump = step.startsWith("bump");
  if (!bump && !step.startsWith("touch")) return undefined;
  return { id: "write", key: step.endsWith("A") ? "a" : "b", bump };
};

export const keyOf = (step: string): PairKey => (step.endsWith("A") ? "a" : "b");

/** Put through the handle and wait until the broadcast state reflects it. */
export const putAndSettle = (
  handle: { put: (w: PairWrite) => void; getState: () => Pair },
  w: PairWrite,
) =>
  Effect.promise(async () => {
    const before = handle.getState();
    handle.put(w);
    for (let i = 0; i < 200 && handle.getState() === before; i++) {
      await new Promise((r) => setTimeout(r, 0));
    }
  });

/** Check the invariants after a step; a message on violation. */
export const selectorViolation = (
  step: string,
  shown: string | null | undefined,
  key: PairKey,
  expected: { n: number },
  prev: unknown,
  current: unknown,
): string | undefined => {
  if (shown !== `${key}=${expected.n}`) {
    return `after ${step}: shows ${shown}, expected ${key}=${expected.n}`;
  }
  if (deepEqual(prev, current) && prev !== current) {
    return `after ${step}: reference changed for a deep-equal selection`;
  }
  return undefined;
};

/** Run the property; on failure, report the shrunk steps and what broke. */
export const checkSelectorModel = <Step>(
  steps: Schema.Codec<Step, Step>,
  run: (steps: readonly Step[]) => Effect.Effect<string | undefined>,
) =>
  Effect.gen(function* () {
    const result = yield* Arbitrary.checkEffect(
      Arbitrary.array(Arbitrary.schema(steps), { maxLength: 15 }),
      (input) => run(input).pipe(Effect.map((v) => v === undefined)),
      options,
    );
    const outcome =
      result._tag === "Falsified"
        ? { steps: result.shrunkInput, violation: yield* run(result.shrunkInput) }
        : result._tag;
    assertEquals(outcome, "Passed", `seed ${seed}`);
  });
