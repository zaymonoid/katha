import { makeStore } from "@zaymonoid/katha";
import { Clock, Effect } from "effect";
import { TestClock } from "effect/testing";
import type { Demo, DemoRecord } from "@/components/demos/demo";
import { makeDemoStore } from "@/components/demos/demo-store";

/** Time after the last handler ends, in milliseconds. Covers the delay before "ignored" records. */
const margin = 1000;

/** Run the demo's burst in a real store on a test clock, and return what the handlers recorded. */
export const recordBurst = (demo: Demo, duration: number): Promise<readonly DemoRecord[]> =>
  Effect.gen(function* () {
    const records: DemoRecord[] = [];
    const clock = yield* Clock.Clock;
    const { config, nextAction } = makeDemoStore(
      demo,
      () => clock.currentTimeMillisUnsafe(),
      (record) => records.push(record),
    );
    const store = yield* makeStore(config);
    for (const at of demo.burst.toSorted((a, b) => a - b)) {
      yield* TestClock.setTime(at);
      yield* store.dispatch(nextAction(duration));
    }
    const waits = demo.lanes.map((lane) => (lane.process === "debounce" ? lane.wait : 0));
    yield* TestClock.adjust(Math.max(...waits) + duration + margin);
    return records;
  }).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise);
