import type { Node, Root } from "fumadocs-core/page-tree";
import type { Problem } from "./problem";

const urlsIn = (nodes: readonly Node[]): readonly string[] =>
  nodes.flatMap((node) => {
    if (node.type === "page") return [node.url];
    if (node.type === "separator") return [];
    return [...(node.index ? [node.index.url] : []), ...urlsIn(node.children)];
  });

/** Pages that the sidebar does not show, or shows more than once. */
export const sidebarProblems = (
  pages: readonly { readonly url: string; readonly file: string }[],
  sidebar: Root,
): readonly Problem[] => {
  const urls = urlsIn(sidebar.children);
  return pages.flatMap(({ url, file }) => {
    const entries = urls.filter((listed) => listed === url).length;
    if (entries === 1) return [];
    const message =
      entries === 0
        ? "not in the sidebar: add the page to meta.json, and check lib/sidebar.ts"
        : `in the sidebar ${entries} times`;
    return [{ file, message }];
  });
};
