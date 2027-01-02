import { useEffect } from "react";
import { claimDebugger, liveStateOf } from "@/components/demos/snippet-debuggers";
import { store } from "@/snippets/tutorial/hold/store";
import { ToastList as HoldList } from "@/snippets/tutorial/hold/toast-list";

export const appDebugger = claimDebugger();

const releaseAll = () => {
  for (const { id, held } of liveStateOf(store, appDebugger).toasts.items) {
    if (held) store.dispatch({ id: "toast/release", data: { id } });
  }
};

/** The tutorial's last step. The store outlives the page, and leaving by keyboard sends no pointer event. */
export function ToastList() {
  useEffect(() => releaseAll, []);
  return <HoldList />;
}
