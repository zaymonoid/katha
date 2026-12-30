import { useEffect } from "react";
import { store } from "@/snippets/tutorial/hold/store";
import { ToastList } from "@/snippets/tutorial/hold/toast-list";

const releaseAll = () => {
  for (const { id, held } of store.getState().toasts.items) {
    if (held) store.dispatch({ id: "toast/release", data: { id } });
  }
};

/** The tutorial's last step. The store outlives the page, and leaving by keyboard sends no pointer event. */
export function LiveToastList() {
  useEffect(() => releaseAll, []);
  return <ToastList />;
}
