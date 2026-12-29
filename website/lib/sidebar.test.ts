import type { Node, Root } from "fumadocs-core/page-tree";
import { expect, test } from "vitest";
import { sidebarTree } from "./sidebar";

const page = (name: string, url: string): Node => ({ type: "page", name, url });
const heading = (name: string): Node => ({ type: "separator", name });
const tree = (...children: Node[]): Root => ({ name: "docs", children });

/** Names, with the pages of a folder in an array after the folder. */
const outline = (nodes: readonly Node[]): readonly unknown[] =>
  nodes.flatMap((node): readonly unknown[] =>
    node.type === "folder" ? [node.name, outline(node.children)] : [node.name],
  );

test("a page with the name of the heading above is called Overview", () => {
  const source = tree(
    heading("Processes"),
    page("Processes", "/docs/concepts/processes"),
    page("Store", "/docs/concepts/store"),
  );
  expect(outline(sidebarTree(source).children)).toEqual(["Processes", "Overview", "Store"]);
  expect(outline(source.children)).toEqual(["Processes", "Processes", "Store"]);
});

test("the combinators are nested under their overview, in the order of the source", () => {
  const { children } = sidebarTree(
    tree(
      heading("Combinators"),
      page("Combinators", "/docs/concepts/combinators"),
      page("takeLatest", "/docs/concepts/take-latest"),
      page("takeEvery", "/docs/concepts/take-every"),
      heading("Guides"),
      page("Testing", "/docs/guides/testing"),
    ),
  );
  expect(outline(children)).toEqual([
    "Combinators",
    "Overview",
    ["takeLatest", "takeEvery"],
    "Guides",
    "Testing",
  ]);
  expect(children[1]).toMatchObject({
    collapsible: false,
    index: { url: "/docs/concepts/combinators", name: "Overview" },
  });
});

test("the group for defining queries has its own name", () => {
  const { children } = sidebarTree(
    tree(
      page("Defining queries", "/docs/query/defining-queries"),
      page("Wiring", "/docs/query/wiring"),
    ),
  );
  expect(outline(children)).toEqual(["Queries", ["Wiring"]]);
});
