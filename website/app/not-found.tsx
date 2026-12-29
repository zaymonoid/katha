import { HomeLayout } from "fumadocs-ui/layouts/home";
import type { Metadata } from "next";
import Link from "next/link";
import { SearchButton } from "@/components/search-button";
import { baseOptions } from "@/lib/layout.shared";

export const metadata: Metadata = {
  title: "Page not found",
  description: "No page has this address.",
};

export default function NotFound() {
  return (
    <HomeLayout {...baseOptions()}>
      <main className="home">
        <h1 className="home-title">Page not found</h1>
        <p className="home-meaning">
          No page has this address. Search the docs, or start from the{" "}
          <Link href="/docs">introduction</Link>, the{" "}
          <Link href="/docs/quick-start">quick start</Link> or the{" "}
          <Link href="/docs/reference/glossary">glossary</Link>.
        </p>
        <p className="home-actions">
          <SearchButton />
        </p>
      </main>
    </HomeLayout>
  );
}
