"use client";
import {
  type ActionsOf,
  combineReducers,
  type Process,
  type StateOf,
  type StoreConfig,
} from "@zaymonoid/katha";
import { defineQuery, initialQueriesState, queriesReducer } from "@zaymonoid/katha/query";
import { Data, Effect } from "effect";
import { useEffect, useRef } from "react";
import { useDemoStore } from "@/components/demos/use-demo-store";

const reduce = combineReducers({ queries: queriesReducer });
type State = StateOf<typeof reduce>;
type Action = ActionsOf<typeof reduce>;

class LibraryError extends Data.TaggedError("LibraryError")<{ readonly message: string }> {}

const answer = <A,>(value: A) => Effect.succeed(value).pipe(Effect.delay(1200));

const storiesQuery = defineQuery("stories", (_: State) => [
  {
    key: "panchatantra",
    fetch: answer(["The Monkey and the Crocodile", "The Tortoise and the Geese"]),
  },
  { key: "aesop", fetch: answer(["The Crow and the Pitcher", "The Dog and Its Reflection"]) },
]);

const readerQuery = defineQuery("reader", (_: State) => ({
  key: "u1",
  fetch: answer({ id: "u1", name: "Ada", borrowed: 2 }),
}));

const loansQuery = defineQuery("loans", (_: State) => ({
  key: "u1",
  fetch: Effect.fail(new LibraryError({ message: "the library is closed" })).pipe(
    Effect.delay(1200),
  ),
}));

const rootProcess: Process<State, Action> = (ctx) =>
  Effect.gen(function* () {
    yield* storiesQuery.process(ctx);
    yield* readerQuery.process(ctx);
    yield* loansQuery.process(ctx);
  });

const config: StoreConfig<State, Action, never> = {
  initialState: { queries: initialQueriesState },
  reduce,
  process: rootProcess,
};

/** The real panel, open, inspecting a small store. */
export function DevtoolsDemo() {
  const store = useDemoStore(config);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (store === null) return;
    let panel: HTMLElement | undefined;
    let stopped = false;
    // The module defines a custom element, so it loads in the browser only.
    import("@zaymonoid/katha/query-devtools").then(({ QueryDevtools }) => {
      if (stopped || frame.current === null) return;
      const element = new QueryDevtools();
      element.store = store;
      frame.current.append(element);
      panel = element;
      element.updateComplete.then(() => element.querySelector("button")?.click());
    });
    return () => {
      stopped = true;
      panel?.remove();
    };
  }, [store]);

  return <section className="demo-devtools not-prose" aria-label="Query devtools" ref={frame} />;
}
