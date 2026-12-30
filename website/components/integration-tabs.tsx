"use client";
import { Tabs } from "fumadocs-ui/components/tabs";
import { type ReactNode, useState, useSyncExternalStore } from "react";

const storageKey = "katha-docs-integration";
const invitation = "write-your-own";

/** The reader's choice, for when the browser blocks storage. */
let chosen: string | undefined;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const isIncluded = (value: unknown): value is string => value === "react" || value === "lit";

const readChoice = (): string => {
  if (chosen === undefined) {
    try {
      const stored = localStorage.getItem(storageKey);
      if (isIncluded(stored)) chosen = stored;
    } catch {}
  }
  return chosen ?? "react";
};

const choose = (integration: string) => {
  chosen = integration;
  try {
    localStorage.setItem(storageKey, integration);
  } catch {}
  for (const listener of listeners) listener();
};

/**
 * Tabs that share and remember the choice between React and Lit. Opening "Write your own" affects
 * one example only: its text is the same everywhere, and other examples keep showing code. A
 * Fumadocs `groupId` would switch every example to it, so this component controls the value.
 */
export function IntegrationTabsRoot({ children }: { children: ReactNode }) {
  const integration = useSyncExternalStore(subscribe, readChoice, () => "react");
  const [invited, setInvited] = useState(false);
  // The types of Tabs omit these props, but Tabs passes them on.
  const controlled = {
    value: invited ? invitation : integration,
    onValueChange: (value: unknown) => {
      setInvited(value === invitation);
      if (isIncluded(value)) choose(value);
    },
  };

  return (
    <Tabs items={["React", "Lit", "Write your own"]} {...controlled}>
      {children}
    </Tabs>
  );
}
