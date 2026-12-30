"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

/** The tutorial's project after each step. Each loads in the browser only, because it starts a store. */
const steps = {
  show: dynamic(() => import("@/snippets/tutorial/show/toast-list").then((m) => m.ToastList), {
    ssr: false,
  }),
  clear: dynamic(() => import("@/snippets/tutorial/clear/toast-list").then((m) => m.ToastList), {
    ssr: false,
  }),
  every: dynamic(() => import("@/snippets/tutorial/every/toast-list").then((m) => m.ToastList), {
    ssr: false,
  }),
  hold: dynamic(() => import("@/components/demos/toast-list").then((m) => m.LiveToastList), {
    ssr: false,
  }),
};

export function ToastDemo({ step }: { readonly step: keyof typeof steps }) {
  const Step = steps[step];
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);

  // The page shows the last step twice, from one store. A screen reader must announce a toast once.
  useEffect(() => {
    if (!section.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={section} className="demo toasts not-prose" aria-label="Toasts">
      {visible && <Step />}
    </section>
  );
}
