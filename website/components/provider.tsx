"use client";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { ReactNode } from "react";
import { LinkCardRoot } from "@/components/link-card";
import SearchDialog from "@/components/search";

export function Provider({ children }: { children: ReactNode }) {
  return (
    <RootProvider search={{ SearchDialog }} theme={{ hotKey: false }}>
      {children}
      <LinkCardRoot />
    </RootProvider>
  );
}
