import Link from "fumadocs-core/link";
import { type ComponentProps, isValidElement, type ReactNode } from "react";
import { CardLink } from "@/components/link-card";
import { loadLinkCard, type Page } from "@/lib/link-card";
import { source } from "@/lib/source";

/** The text of a link, without its formatting. */
const textOf = (node: ReactNode): string => {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
};

/**
 * A link in page content. A link to a docs page gets a card, whose text is written into the page
 * when the site is built. `from` is the page that contains the link.
 */
export async function DocsLink({
  from,
  href = "",
  ...props
}: ComponentProps<typeof Link> & { from?: Page }) {
  const target = from ? source.resolveHref(href, from) : href;
  const card = await loadLinkCard(target, textOf(props.children), from);
  return card ? (
    <CardLink {...props} href={target} card={card} />
  ) : (
    <Link {...props} href={target} />
  );
}
