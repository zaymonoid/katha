import { structure } from "fumadocs-core/mdx-plugins/remark-structure";
import { isTerm } from "@/lib/card-text";
import { source } from "@/lib/source";

export type Page = ReturnType<typeof source.getPages>[number];

/** What the card for a link shows. */
export type LinkCard = {
  readonly title: string;
  /** The heading that the link's anchor points to. */
  readonly heading?: string;
  readonly text: string;
};

const glossary = "/docs/reference/glossary";

/** Glossary entries end with a link to a page, which a card cannot show. */
const withoutReference = (entry: string): string => entry.replace(/\s*See [^.]*\.$/, "");

/**
 * Reads the Markdown, because loading a page would compile its examples. Without the removal of the
 * frontmatter, its closing `---` makes a heading of the lines above.
 */
const outlineOf = async (page: Page) =>
  structure((await page.data.getText("raw")).replace(/^---\n[\s\S]*?\n---\n/, ""));

type Definition = { readonly id: string; readonly term: string; readonly text: string };

/** The definition of every Glossary term. `id` is the anchor of the term's heading. */
export const loadDefinitions = async (): Promise<readonly Definition[]> => {
  const page = source.getPageByHref(glossary)?.page;
  if (page === undefined) return [];
  const { headings, contents } = await outlineOf(page);
  return headings.map(({ id, content }) => {
    const entry = contents.filter(({ heading }) => heading === id);
    const text = withoutReference(entry.map((block) => block.content).join(" "));
    return { id, term: content, text };
  });
};

/**
 * The card for a link, or undefined if the link needs none: the target is not a docs page, or is
 * the page that contains the link.
 *
 * The card shows the page's title and description. A link to a section also shows the heading, and
 * the Glossary's definition if `linkText` or the heading is a term, because a page's description
 * does not define the terms of its sections.
 */
export const loadLinkCard = async (
  href: string,
  linkText: string,
  from?: Page,
): Promise<LinkCard | undefined> => {
  const target = source.getPageByHref(href);
  if (target === undefined || target.page.url === from?.url) return undefined;
  const { page, hash } = target;
  const card = { title: page.data.title, text: page.data.description ?? "" };
  if (!hash) return card;

  const definitions = await loadDefinitions();
  if (page.url === glossary) {
    const entry = definitions.find(({ id }) => id === hash);
    return entry ? { title: entry.term, text: entry.text } : card;
  }
  const heading = (await outlineOf(page)).headings.find(({ id }) => id === hash)?.content;
  if (heading === undefined) return card;
  const defined =
    definitions.find(({ term }) => isTerm(linkText, term)) ??
    definitions.find(({ term }) => isTerm(heading, term));
  if (defined === undefined) return { ...card, heading };
  const { term, text } = defined;
  return isTerm(heading, term) ? { title: term, text } : { title: term, heading, text };
};
