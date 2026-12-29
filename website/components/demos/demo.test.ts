import { describe, expect, test } from "vitest";
import { type Demo, type DemoRecord, handlerTakes, type Lane, linesOf } from "./demo";

const dispatched = (n: number, at: number): DemoRecord => ({ kind: "dispatched", n, at });
const handler = (
  kind: "started" | "finished" | "interrupted" | "ignored",
  n: number,
  at: number,
  lane = 0,
): DemoRecord => ({ kind, lane, n, at });

const takeLatest: Lane = { process: "takeLatest" };
const debounce: Lane = { process: "debounce", wait: 500 };

describe("linesOf", () => {
  test("an action waits until its handler starts", () => {
    expect(linesOf([dispatched(0, 10)], takeLatest, 0)).toEqual([
      { n: 0, at: 10, startedAt: null, endedAt: null, status: "waiting" },
    ]);
  });

  test("a handler that has not ended is running", () => {
    expect(linesOf([dispatched(0, 10), handler("started", 0, 20)], takeLatest, 0)).toEqual([
      { n: 0, at: 10, startedAt: 20, endedAt: null, status: "running" },
    ]);
  });

  test("an interrupted handler ends when the interruption is recorded", () => {
    const records = [
      dispatched(0, 0),
      handler("started", 0, 0),
      dispatched(1, 100),
      handler("interrupted", 0, 101),
      handler("started", 1, 102),
      handler("finished", 1, 600),
    ];
    expect(linesOf(records, takeLatest, 0)).toEqual([
      { n: 0, at: 0, startedAt: 0, endedAt: 101, status: "interrupted" },
      { n: 1, at: 100, startedAt: 102, endedAt: 600, status: "finished" },
    ]);
  });

  test("an ignored action ends when it was dispatched", () => {
    const records = [
      dispatched(0, 0),
      handler("started", 0, 0),
      dispatched(1, 100),
      handler("ignored", 1, 250),
    ];
    expect(linesOf(records, { process: "takeLeading" }, 0)[1]).toEqual({
      n: 1,
      at: 100,
      startedAt: null,
      endedAt: 100,
      status: "ignored",
    });
  });

  test("a debounced action stops waiting at the next action, before and after it is ignored", () => {
    const records = [dispatched(0, 0), dispatched(1, 200)];
    const line = { n: 0, at: 0, startedAt: null, endedAt: 200 };
    expect(linesOf(records, debounce, 0)).toEqual([
      { ...line, status: "waiting" },
      { n: 1, at: 200, startedAt: null, endedAt: null, status: "waiting" },
    ]);
    expect(linesOf([...records, handler("ignored", 0, 650)], debounce, 0)[0]).toEqual({
      ...line,
      status: "ignored",
    });
  });

  test("a debounced handler that is running keeps its own end", () => {
    const records = [dispatched(0, 0), handler("started", 0, 500), dispatched(1, 700)];
    expect(linesOf(records, debounce, 0)[0]).toMatchObject({ endedAt: null, status: "running" });
  });

  test("records of other lanes, and of actions whose dispatch was dropped, are left out", () => {
    const records = [dispatched(5, 0), handler("started", 5, 0, 1), handler("finished", 4, 10)];
    expect(linesOf(records, takeLatest, 0)).toEqual([
      { n: 5, at: 0, startedAt: null, endedAt: null, status: "waiting" },
    ]);
  });
});

test("a lane with toastProcess needs the action toast/show", () => {
  const rest = { data: ["Saved"], burst: [0], duration: handlerTakes };
  const lanes = [{ process: "toastProcess" }] as const;
  const demo: Demo = { ...rest, action: "toast/show", lanes };
  // @ts-expect-error toastProcess never handles order/place
  const wrong: Demo = { ...rest, action: "order/place", lanes };
  expect([demo.action, wrong.action]).toEqual(["toast/show", "order/place"]);
});
