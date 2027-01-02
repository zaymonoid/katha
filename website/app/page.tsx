import { HomeLayout } from "fumadocs-ui/layouts/home";
import type { Metadata } from "next";
import Link from "next/link";
import { RecordedTimeline } from "@/components/demos/recorded-timeline";
import { DocsLink } from "@/components/docs-link";
import { codeComponents } from "@/components/mdx-code";
import { story } from "@/content/landing.demo";
import ToastProcess from "@/content/landing.mdx";
import { baseOptions } from "@/lib/layout.shared";
import { description, title } from "@/lib/site";

export const metadata: Metadata = { title: { absolute: title }, description };

/** Links here skip prefetching, which would load whole docs pages and their demos. */
const links = [
  { href: "/docs/quick-start", title: "Quick start" },
  { href: "/docs/tutorial", title: "Tutorial" },
  { href: "/docs/concepts/combinators", title: "Combinators" },
  { href: "/docs/query", title: "Query" },
  { href: "/docs/ui/write-your-own", title: "UI integrations" },
  { href: "/docs/devtools", title: "Devtools" },
];

export default function Home() {
  return (
    <HomeLayout {...baseOptions()}>
      <main className="home">
        <RecordedTimeline demo={story} variant="story" />

        <div className="home-columns">
          <header>
            <h1 className="home-title">State management for TypeScript, built on Effect</h1>
            <p className="home-meaning">
              <b>katha</b> /kə.tʰɑː/ <i>n. Sanskrit</i>: a story; a narrative told in sequence,
              where each event arises from the last and shapes what follows.
            </p>
            <p className="home-actions">
              <Link className="button" href="/docs" prefetch={false}>
                Read the docs
              </Link>
            </p>
            <dl className="home-install">
              <dt>npm</dt>
              <dd>
                <code>npm install @zaymonoid/katha effect@^4</code>
              </dd>
              <dt>JSR</dt>
              <dd>
                <code>deno add jsr:@zaymonoid/katha npm:effect@^4</code>
              </dd>
            </dl>
            <p className="home-note">
              katha is a pre-1.0 experimental release. The API is unstable, and any minor version
              may contain breaking changes.
            </p>
          </header>

          <section className="home-code" aria-label="The process that clears the toasts">
            <ToastProcess components={codeComponents} />
          </section>
        </div>

        <nav className="home-links" aria-label="Documentation">
          {links.map((link) => (
            <DocsLink key={link.href} href={link.href} prefetch={false}>
              {link.title}
            </DocsLink>
          ))}
        </nav>
      </main>
    </HomeLayout>
  );
}
