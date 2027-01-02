import { useEffect } from "react";
import { claimDebugger, liveStateOf } from "@/components/demos/snippet-debuggers";
import { GameOfLife } from "@/snippets/GameOfLife";
import { store } from "@/snippets/life";

export const appDebugger = claimDebugger();

/** The quick start's own component and store. The store starts when this module loads. */
export function LifeGame() {
  // The store outlives the page, so the ticker must not keep running on the next one.
  useEffect(
    () => () => {
      if (liveStateOf(store, appDebugger).life.playing) store.dispatch({ id: "life/toggle" });
    },
    [],
  );
  return <GameOfLife />;
}
