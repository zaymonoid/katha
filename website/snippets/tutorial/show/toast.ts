import type { Reducer } from "@zaymonoid/katha";

export type Toast = {
  readonly id: number;
  readonly message: string;
  readonly durationMs: number;
};

export type ToastAction =
  | { readonly id: "toast/show"; readonly data: Omit<Toast, "id"> }
  | { readonly id: "toast/clear"; readonly data: { readonly id: number } };

export interface ToastState {
  readonly lastId: number;
  readonly items: readonly Toast[];
}

export const initialToastState: ToastState = { lastId: 0, items: [] };

export const toastReducer: Reducer<ToastState, ToastAction> = (state, action) => {
  switch (action.id) {
    case "toast/show": {
      const id = state.lastId + 1;
      return { ...state, lastId: id, items: [...state.items, { ...action.data, id }] };
    }
    case "toast/clear":
      return { ...state, items: state.items.filter((toast) => toast.id !== action.data.id) };
    default:
      return undefined;
  }
};
