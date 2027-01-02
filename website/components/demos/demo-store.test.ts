import { expect, test, vi } from "vitest";
import type { Demo, DemoRecord } from "./demo";
import { makeDemoStore } from "./demo-store";
import { runStore } from "./run-store";

const toasts: Demo = {
  action: "toast/show",
  data: ["A"],
  burst: [0],
  duration: { label: "", options: [20], initial: 20 },
  lanes: [{ process: "autoDismiss" }],
};

const startToasts = async () => {
  const records: DemoRecord[] = [];
  const { config, nextAction } = makeDemoStore(
    toasts,
    () => 0,
    (record) => records.push(record),
  );
  const running = await runStore(config);
  const finished = () => records.filter(({ kind }) => kind === "finished").map(({ n }) => n);
  return { ...running, records, finished, show: () => running.handle.dispatch(nextAction(20)) };
};

test("a toast finishes after the debugger has reverted the store", async () => {
  const { appDebugger, finished, handle, show, stop } = await startToasts();
  show();
  await vi.waitFor(() => expect(finished()).toEqual([0]));
  appDebugger.handle.dispatch({ id: "debugger/reverted" });
  await vi.waitFor(() => expect(handle.getState().lastId).toBe(0));
  show();
  await vi.waitFor(() => expect(finished()).toEqual([0, 1]));
  stop();
});

test("an action from the debugger's dispatch box is not drawn", async () => {
  const { appDebugger, handle, records, show, stop, finished } = await startToasts();
  appDebugger.handle.dispatch({
    id: "debugger/dispatched",
    data: { action: { id: "toast/show", data: { message: "A", durationMs: 1 } } as never },
  });
  await vi.waitFor(() => expect(handle.getState().lastId).toBe(1));
  show();
  await vi.waitFor(() => expect(finished()).toEqual([0]));
  expect(records.every(({ n }) => n === 0)).toBe(true);
  stop();
});
