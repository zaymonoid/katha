import { useSelector } from "@zaymonoid/katha/react";
import { store } from "./toast-store";

export function ToastList() {
  const toasts = useSelector(store, (state) => state.toasts);

  return (
    <>
      <button
        type="button"
        onClick={() =>
          store.dispatch({ id: "toast/show", data: { message: "Saved", duration: 3000 } })
        }
      >
        Save
      </button>
      <div role="log">
        {toasts.map((toast) => (
          <p key={toast.id}>{toast.message}</p>
        ))}
      </div>
    </>
  );
}
