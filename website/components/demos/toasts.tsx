"use client";
import type { Debugger } from "@zaymonoid/katha/debugger";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Devtools } from "@/components/demos/devtools";

const loads = {
  show: () => import("@/components/demos/toast-show"),
  clear: () => import("@/components/demos/toast-clear"),
  hold: () => import("@/components/demos/toast-hold"),
};

/** The tutorial's project after each step. Each loads in the browser only, because it starts a store. */
const steps = {
  show: dynamic(() => import("@/components/demos/toast-show").then((m) => m.ToastList), {
    ssr: false,
  }),
  clear: dynamic(() => import("@/components/demos/toast-clear").then((m) => m.ToastList), {
    ssr: false,
  }),
  hold: dynamic(() => import("@/components/demos/toast-hold").then((m) => m.ToastList), {
    ssr: false,
  }),
};

export function ToastDemo({ step }: { readonly step: keyof typeof steps }) {
  const Step = steps[step];
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [appDebugger, setAppDebugger] = useState<Debugger | null>(null);

  // The page shows the last step twice, from one store. A screen reader must announce a toast once.
  useEffect(() => {
    if (!section.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <section ref={section} className="demo toasts not-prose" aria-label="Toasts">
        {visible && <Step />}
      </section>
      <Devtools
        appDebugger={appDebugger}
        start={() => loads[step]().then((loaded) => setAppDebugger(loaded.appDebugger))}
      />
    </>
  );
}
