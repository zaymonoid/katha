"use client";
import dynamic from "next/dynamic";

/** Loads in the browser only, because the module starts a store. */
const LifeGame = dynamic(() => import("@/components/demos/life-game").then((m) => m.LifeGame), {
  ssr: false,
  loading: () => <div className="life-loading" />,
});

export function LifeDemo() {
  return (
    <section className="demo life not-prose" aria-label="Game of Life">
      <LifeGame />
    </section>
  );
}
