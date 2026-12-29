import { expect, test } from "vitest";
import { type Demo, handlerTakes, type Lane, linesOf } from "./demo";
import { recordBurst } from "./record-burst";

const base = { data: ["A", "B", "C", "D"], burst: [0, 250, 500, 1500], duration: handlerTakes };

/** Each action as [status, handler start, end], from a run with 1200 ms handlers. */
const run = async (demo: Demo, duration = 1200) => {
  const records = await recordBurst(demo, duration);
  return linesOf(records, demo.lanes[0], 0).map(({ status, startedAt, endedAt }) => [
    status,
    startedAt,
    endedAt,
  ]);
};
const work = (process: Exclude<Lane["process"], "debounce" | "toastProcess">): Demo => ({
  ...base,
  action: "work/start",
  lanes: [{ process }],
});
const debounced = (wait: number): Demo => ({
  ...base,
  action: "work/start",
  lanes: [{ process: "debounce", wait }],
});

test("takeEvery finishes every handler", async () => {
  expect(await run(work("takeEvery"))).toEqual([
    ["finished", 0, 1200],
    ["finished", 250, 1450],
    ["finished", 500, 1700],
    ["finished", 1500, 2700],
  ]);
});

test("takeLatest interrupts the running handler", async () => {
  expect(await run(work("takeLatest"))).toEqual([
    ["interrupted", 0, 250],
    ["interrupted", 250, 500],
    ["interrupted", 500, 1500],
    ["finished", 1500, 2700],
  ]);
});

test("takeLeading ignores actions while a handler runs", async () => {
  expect(await run(work("takeLeading"))).toEqual([
    ["finished", 0, 1200],
    ["ignored", null, 250],
    ["ignored", null, 500],
    ["finished", 1500, 2700],
  ]);
});

test("debounce waits for quiet, and interrupts a running handler", async () => {
  expect(await run(debounced(500))).toEqual([
    ["ignored", null, 250],
    ["ignored", null, 500],
    ["interrupted", 1000, 1500],
    ["finished", 2000, 3200],
  ]);
});

test("toastProcess clears every toast after its duration", async () => {
  const toasts: Demo = { ...base, action: "toast/show", lanes: [{ process: "toastProcess" }] };
  expect(await run(toasts)).toEqual([
    ["finished", 0, 1200],
    ["finished", 250, 1450],
    ["finished", 500, 1700],
    ["finished", 1500, 2700],
  ]);
});

test("an action can be dispatched at any time", async () => {
  expect(await run({ ...work("takeEvery"), burst: [0, 125] }, 500)).toEqual([
    ["finished", 0, 500],
    ["finished", 125, 625],
  ]);
});

test("the recording lasts until a long debounce has finished", async () => {
  expect(await run({ ...debounced(3000), burst: [0] }, 500)).toEqual([["finished", 3000, 3500]]);
});
