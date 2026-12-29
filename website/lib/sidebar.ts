import type { Item, Node, Root } from "fumadocs-core/page-tree";

type Group = {
  /** The page that stays at the top level, with the other pages indented under it. */
  readonly index: string;
  readonly name?: string;
  readonly pages: readonly string[];
};

const groups: readonly Group[] = [
  {
    index: "/docs/concepts/combinators",
    pages: [
      "/docs/concepts/take-every",
      "/docs/concepts/take-latest",
      "/docs/concepts/take-leading",
      "/docs/concepts/debounce",
      "/docs/concepts/take",
    ],
  },
  {
    index: "/docs/query/defining-queries",
    name: "Queries",
    pages: ["/docs/query/wiring", "/docs/query/cache", "/docs/query/invalidation"],
  },
  {
    index: "/docs/query/mutations",
    pages: ["/docs/query/triggering-mutations", "/docs/query/optimistic-updates"],
  },
];

/** Pages called "Overview" although their name differs from the heading above. */
const overviews: ReadonlySet<string> = new Set(["/docs/query"]);

/** Calls a page "Overview" when its group's heading, directly above, already has the page's name. */
const nameOverviews = (nodes: readonly Node[]): readonly Node[] =>
  nodes.map((node, index) => {
    if (node.type !== "page") return node;
    const above = nodes[index - 1];
    const repeatsHeading = above?.type === "separator" && above.name === node.name;
    return repeatsHeading || overviews.has(node.url) ? { ...node, name: "Overview" } : node;
  });

const isPage = (node: Node): node is Item => node.type === "page";

/** Puts a group's pages under its index page, in a folder that is always open. */
const nest = (nodes: readonly Node[], { index, name, pages }: Group): readonly Node[] =>
  nodes.flatMap((node): readonly Node[] => {
    if (!isPage(node)) return [node];
    if (pages.includes(node.url)) return [];
    if (node.url !== index) return [node];
    const page = { ...node, name: name ?? node.name };
    const children = nodes.filter(isPage).filter(({ url }) => pages.includes(url));
    return [{ type: "folder", name: page.name, index: page, collapsible: false, children }];
  });

/** The page tree as the sidebar shows it. The source's own tree keeps the full page names. */
export const sidebarTree = (tree: Root): Root => ({
  ...tree,
  children: [...groups.reduce(nest, nameOverviews(tree.children))],
});
