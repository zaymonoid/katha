import type { Action, StoreHandle } from "@zaymonoid/katha";
import { deepEqual } from "fast-equals";
import { type ComputedRef, computed, onMounted, onUnmounted, shallowRef } from "vue";

export function useSelector<S, A extends Action, T>(
  store: StoreHandle<S, A>,
  select: (state: S) => T,
): ComputedRef<T> {
  const state = shallowRef(store.getState());
  let unsubscribe = () => {};

  onMounted(() => {
    unsubscribe = store.subscribe((next) => {
      state.value = next;
    });
  });
  onUnmounted(() => unsubscribe());

  return computed<T>((previous) => {
    const next = select(state.value);
    return previous !== undefined && deepEqual(previous, next) ? previous : next;
  });
}
