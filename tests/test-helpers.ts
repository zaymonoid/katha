import { assertEquals } from "@std/assert";
import { Arbitrary, type Cause, Effect, Logger, Schema } from "effect";
import { deepEqual } from "fast-equals";
import { makeStore } from "../src/makeStore.ts";
import type { Action, StoreHandle } from "../src/types.ts";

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
// reads from outside, and adapter-specific lifecycle events — over a randomly
// shaped StoreHandle and selector, and after every step checks: the screen
// shows the committed key's selection from the current state, and a deep-equal
// selection keeps its reference. Seed is fixed for reproducibility; override
// with `PBT_SEED=<n>` to explore.

const seed = Number(Deno.env.get("PBT_SEED") ?? 1);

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

/** Dispatch through the handle and wait until the broadcast state reflects it. */
export const dispatchAndSettle = (
  handle: { dispatch: (w: PairWrite) => void; getState: () => Pair },
  w: PairWrite,
) =>
  Effect.promise(async () => {
    const before = handle.getState();
    handle.dispatch(w);
    for (let i = 0; i < 200 && handle.getState() === before; i++) {
      await new Promise((r) => setTimeout(r, 0));
    }
  });

// --- Handle shape ---------------------------------------------------------

/**
 * How one StoreHandle method is implemented: an own closure (makeStore's
 * style) or a prototype method that uses `this`. Both are valid for the
 * public type; an adapter that calls a method detached from its handle breaks
 * on the second.
 */
const Receiver = Schema.Literals(["closure", "method"]);
export const HandleShape = Schema.Struct({
  dispatch: Receiver,
  subscribe: Receiver,
  getState: Receiver,
});
export type HandleShape = typeof HandleShape.Type;

class MethodHandle<S, A extends Action> implements StoreHandle<S, A> {
  constructor(private readonly inner: StoreHandle<S, A>) {}
  dispatch(action: A): void {
    this.inner.dispatch(action);
  }
  put(action: A): void {
    this.dispatch(action);
  }
  subscribe(fn: (state: S) => void): () => void {
    return this.inner.subscribe(fn);
  }
  getState(): S {
    return this.inner.getState();
  }
}

/** Re-implement `inner` with each method shaped as `shape` says. */
export const shapeHandle = <S, A extends Action>(
  inner: StoreHandle<S, A>,
  shape: HandleShape,
): StoreHandle<S, A> => {
  const handle = new MethodHandle(inner);
  const closures: Partial<StoreHandle<S, A>> = {
    ...(shape.dispatch === "closure" && { dispatch: (a: A) => inner.dispatch(a) }),
    ...(shape.subscribe === "closure" && {
      subscribe: (fn: (s: S) => void) => inner.subscribe(fn),
    }),
    ...(shape.getState === "closure" && { getState: () => inner.getState() }),
  };
  return Object.assign(handle, closures);
};

// --- Selector kind --------------------------------------------------------

/**
 * What the selector returns for the current key: the slice itself, a field
 * reached through it (throws if the key isn't set yet), or a derived object
 * built fresh on every call (deep equality must keep its reference).
 */
export const SelectorKind = Schema.Literals(["slice", "field", "derived"]);
export type SelectorKind = typeof SelectorKind.Type;
export type Selection = { readonly n: number } | number;

export const selectorOf =
  (kind: SelectorKind, key: () => PairKey) =>
  (s: Pair): Selection => {
    switch (kind) {
      case "slice":
        return s[key()];
      case "field":
        return s[key()].n;
      case "derived":
        return { n: s[key()].n };
    }
  };

/** The number a selection shows. */
export const shownN = (v: Selection | undefined): number | undefined =>
  typeof v === "number" ? v : v?.n;

// --- Checking ---------------------------------------------------------------

/** The value type an Arbitrary generates. */
export type Generated<T> = T extends Arbitrary.Arbitrary<infer A> ? A : never;

/** The parts of a run every adapter's property test generates. */
export const selectorRunFields = <Step>(steps: Schema.Codec<Step, Step>) => ({
  shape: Arbitrary.schema(HandleShape),
  selector: Arbitrary.schema(SelectorKind),
  steps: Arbitrary.array(Arbitrary.schema(steps), { maxLength: 15 }),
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

/** Run the property; on failure, report the shrunk input and what broke. */
export const checkSelectorModel = <Input>(
  input: Arbitrary.Arbitrary<Input>,
  run: (input: Input) => Effect.Effect<string | undefined>,
  runs = 100,
) =>
  Effect.gen(function* () {
    // A throw (e.g. during a render) is a violation too, not a crashed check.
    const attempt = (i: Input) =>
      run(i).pipe(Effect.catchDefect((e) => Effect.succeed(`threw: ${e}`)));
    const result = yield* Arbitrary.checkEffect(
      input,
      (i) => attempt(i).pipe(Effect.map((v) => v === undefined)),
      { runs, seed },
    );
    const outcome =
      result._tag === "Falsified"
        ? { input: result.shrunkInput, violation: yield* attempt(result.shrunkInput) }
        : result._tag;
    assertEquals(outcome, "Passed", `seed ${seed}`);
  });
