import type { Action, StoreConfig, StoreHandle } from "@zaymonoid/katha";
import { useEffect, useState } from "react";
import { runStore } from "@/components/demos/run-store";

/** Run a store while the component is mounted. A new config replaces the store. */
export function useDemoStore<S, A extends Action>(
  config: StoreConfig<S, A, never>,
): StoreHandle<S, A> | null {
  const [handle, setHandle] = useState<StoreHandle<S, A> | null>(null);

  useEffect(() => {
    let stopped = false;
    const running = runStore(config);
    running.then(
      (store) => {
        if (!stopped) setHandle(store.handle);
      },
      (error) => console.error("Demo store failed to start", error),
    );
    return () => {
      stopped = true;
      running.then(
        (store) => store.stop(),
        () => {},
      );
    };
  }, [config]);

  return handle;
}
