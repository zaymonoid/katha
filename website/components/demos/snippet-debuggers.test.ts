import type { Debugger } from "@zaymonoid/katha/debugger";
import { expect, test, vi } from "vitest";
import { store as life } from "@/snippets/life";
import { store as clear } from "@/snippets/tutorial/clear/store";
import { store as hold } from "@/snippets/tutorial/hold/store";
import { store as show } from "@/snippets/tutorial/show/store";
import { liveStateOf } from "./snippet-debuggers";

// As in the demos, the modules that claim the debuggers load the stores.
const { lifeDebugger, showDebugger, clearDebugger, holdDebugger } = await vi.hoisted(async () => ({
  lifeDebugger: (await import("./life-game")).appDebugger,
  showDebugger: (await import("./toast-show")).appDebugger,
  clearDebugger: (await import("./toast-clear")).appDebugger,
  holdDebugger: (await import("./toast-hold")).appDebugger,
}));

const idsOf = (appDebugger: Debugger) =>
  appDebugger.handle
    .getState()
    .steps.map((step) => (step.kind === "action" ? step.action.id : step.label));

const toast = { id: "toast/show", data: { message: "Saved", durationMs: 60_000 } } as const;

test("each snippet's store has its own debugger, which records from the first action", async () => {
  life.dispatch({ id: "life/step" });
  show.dispatch(toast);
  await vi.waitFor(() => {
    expect(idsOf(lifeDebugger)).toEqual(["life/step"]);
    expect(idsOf(showDebugger)).toEqual(["toast/show"]);
  });
  expect(idsOf(clearDebugger)).toEqual([]);
  clear.dispatch(toast);
  await vi.waitFor(() => expect(idsOf(clearDebugger)).toEqual(["toast/show"]));
  expect(idsOf(showDebugger)).toEqual(["toast/show"]);
  expect(idsOf(holdDebugger)).toEqual([]);
});

test("the live state is known while the store is held in the past", async () => {
  hold.dispatch(toast);
  hold.dispatch(toast);
  await vi.waitFor(() => expect(idsOf(holdDebugger)).toHaveLength(2));
  holdDebugger.handle.dispatch({ id: "debugger/stepped", data: { by: -1 } });
  await vi.waitFor(() => expect(hold.getState().toasts.items).toHaveLength(1));
  expect(liveStateOf(hold, holdDebugger).toasts.items).toHaveLength(2);
});
