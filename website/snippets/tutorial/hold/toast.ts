import type { Reducer } from "@zaymonoid/katha";

export type Toast = {
  readonly id: number;
  readonly message: string;
  readonly durationMs: number;
  readonly held: boolean;
};

export type ToastAction =
  | { readonly id: "toast/show"; readonly data: Omit<Toast, "id" | "held"> }
  | { readonly id: "toast/clear"; readonly data: { readonly id: number } }
  | { readonly id: "toast/hold"; readonly data: { readonly id: number } }
  | { readonly id: "toast/release"; readonly data: { readonly id: number } };

export interface ToastState {
  readonly lastId: number;
  readonly toasts: readonly Toast[];
}

export const initialToastState: ToastState = { lastId: 0, toasts: [] };

export const toastReducer: Reducer<ToastState, ToastAction> = (state, action) => {
  switch (action.id) {
    case "toast/show": {
      const id = state.lastId + 1;
      return {
        ...state,
        lastId: id,
        toasts: [...state.toasts, { ...action.data, id, held: false }],
      };
    }
    case "toast/clear":
      return { ...state, toasts: state.toasts.filter((toast) => toast.id !== action.data.id) };
    case "toast/hold":
    case "toast/release": {
      const held = action.id === "toast/hold";
      return {
        ...state,
        toasts: state.toasts.map((toast) =>
          toast.id === action.data.id ? { ...toast, held } : toast,
        ),
      };
    }
    default:
      return undefined;
  }
};
