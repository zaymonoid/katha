import type { Debugger } from "@zaymonoid/katha/debugger";

type Key = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;
type DebuggerAction = Parameters<Debugger["handle"]["dispatch"]>[0];

/** What a key does in the debugger, or null when the key belongs to the page. */
export const actionOfKey = (event: Key, travelling: boolean): DebuggerAction | null => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case "ArrowLeft":
      return { id: "debugger/stepped", data: { by: -1 } };
    case "ArrowRight":
      return { id: "debugger/stepped", data: { by: 1 } };
    case "Escape":
      return travelling ? { id: "debugger/live" } : null;
    default:
      return null;
  }
};
