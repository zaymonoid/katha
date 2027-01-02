import type { Action, StoreConfig } from "@zaymonoid/katha";
import { useEffect, useState } from "react";
import { type RunningStore, runStore } from "@/components/demos/run-store";

/** Run a store while the component is mounted. A new config replaces the store. */
export function useDemoStore<S, A extends Action>(
  config: StoreConfig<S, A, never>,
): RunningStore<S, A> | null {
  const [store, setStore] = useState<RunningStore<S, A> | null>(null);

  useEffect(() => {
    let stopped = false;
    const running = runStore(config);
    running.then(
      (started) => {
        if (!stopped) setStore(started);
      },
      (error) => console.error("Demo store failed to start", error),
    );
    return () => {
      stopped = true;
      running.then(
        (started) => started.stop(),
        () => {},
      );
    };
  }, [config]);

  return store;
}
