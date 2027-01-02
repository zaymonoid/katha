import { useSelector } from "@zaymonoid/katha/react";
import { store } from "./store";
import "./toast.css";

export function ToastList() {
  const toasts = useSelector(store, (state) => state.toasts.items);

  return (
    <>
      <button
        type="button"
        onClick={() =>
          store.dispatch({ id: "toast/show", data: { message: "Saved", durationMs: 3000 } })
        }
      >
        Save
      </button>
      <div role="log">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            onPointerEnter={() => store.dispatch({ id: "toast/hold", data: { id: toast.id } })}
            onPointerLeave={() => store.dispatch({ id: "toast/release", data: { id: toast.id } })}
          >
            {toast.message} #{toast.id}{" "}
            <button
              type="button"
              aria-label={`Close toast ${toast.id}`}
              onClick={() => store.dispatch({ id: "toast/clear", data: { id: toast.id } })}
            >
              ×
            </button>
            <span
              className="timer"
              style={{
                animation: `${toast.durationMs}ms linear forwards run-out ${toast.held ? "paused" : "running"}`,
              }}
            />
          </p>
        ))}
      </div>
    </>
  );
}
