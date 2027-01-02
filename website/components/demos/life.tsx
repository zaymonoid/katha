"use client";
import type { Debugger } from "@zaymonoid/katha/debugger";
import dynamic from "next/dynamic";
import { useState } from "react";
import { Devtools } from "@/components/demos/devtools";

const load = () => import("@/components/demos/life-game");

/** Loads in the browser only, because the module starts a store. */
const LifeGame = dynamic(() => import("@/components/demos/life-game").then((m) => m.LifeGame), {
  ssr: false,
  loading: () => <div className="life-loading" />,
});

export function LifeDemo() {
  const [appDebugger, setAppDebugger] = useState<Debugger | null>(null);
  return (
    <>
      <section className="demo life not-prose" aria-label="Game of Life">
        <LifeGame />
      </section>
      <Devtools
        appDebugger={appDebugger}
        start={() => load().then((game) => setAppDebugger(game.appDebugger))}
      />
    </>
  );
}
