"use client";
import { Tabs } from "fumadocs-ui/components/tabs";
import { type ReactNode, useState, useSyncExternalStore } from "react";

const storageKey = "katha-docs-framework";
const invitation = "your-framework";

/** The reader's choice, for when the browser blocks storage. */
let chosen: string | undefined;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const isFramework = (value: unknown): value is string => value === "react" || value === "lit";

const readChoice = (): string => {
  if (chosen === undefined) {
    try {
      const stored = localStorage.getItem(storageKey);
      if (isFramework(stored)) chosen = stored;
    } catch {}
  }
  return chosen ?? "react";
};

const choose = (framework: string) => {
  chosen = framework;
  try {
    localStorage.setItem(storageKey, framework);
  } catch {}
  for (const listener of listeners) listener();
};

/**
 * Tabs that share and remember the choice between React and Lit. Opening "Your framework" affects
 * one example only: its text is the same everywhere, and other examples keep showing code. A
 * Fumadocs `groupId` would switch every example to it, so this component controls the value.
 */
export function FrameworkTabsRoot({ children }: { children: ReactNode }) {
  const framework = useSyncExternalStore(subscribe, readChoice, () => "react");
  const [invited, setInvited] = useState(false);
  // The types of Tabs omit these props, but Tabs passes them on.
  const controlled = {
    value: invited ? invitation : framework,
    onValueChange: (value: unknown) => {
      setInvited(value === invitation);
      if (isFramework(value)) choose(value);
    },
  };

  return (
    <Tabs items={["React", "Lit", "Your framework"]} {...controlled}>
      {children}
    </Tabs>
  );
}
