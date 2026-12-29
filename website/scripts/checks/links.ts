import path from "node:path";
import { visit } from "unist-util-visit";
import { parseMdx } from "../mdx";
import type { Doc, Problem } from "./problem";

export type LinkTarget = {
  readonly url: string;
  readonly file: string;
  readonly anchors: ReadonlySet<string>;
};

type Link = { readonly href: string; readonly line: number | undefined };

/** String literals that start with /docs. */
const linksInCode = (code: string): readonly Link[] =>
  code.split("\n").flatMap((text, index) =>
    [...text.matchAll(/["'`](\/docs(?:[/#?][^"'`]*)?)["'`]/g)].map((match) => ({
      href: match[1],
      line: index + 1,
    })),
  );

/** Links in Markdown syntax, `href` strings on any component, and /docs strings in expressions. */
const linksInMdx = (mdx: string): readonly Link[] => {
  const links: Link[] = [];
  const outsideCode = mdx.split("\n");
  visit(parseMdx(mdx), (node) => {
    const line = node.position?.start.line;
    if (node.type === "code" && node.position) {
      const { start, end } = node.position;
      outsideCode.fill("", start.line - 1, end.line);
    }
    if (node.type === "link" || node.type === "definition") links.push({ href: node.url, line });
    if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") {
      for (const attribute of node.attributes) {
        if (attribute.type !== "mdxJsxAttribute" || attribute.name !== "href") continue;
        // linksInCode finds /docs strings.
        if (typeof attribute.value === "string" && !attribute.value.startsWith("/docs")) {
          links.push({ href: attribute.value, line });
        }
      }
    }
  });
  return [...links, ...linksInCode(outsideCode.join("\n"))];
};

/** Links to pages and headings that do not exist, in MDX and in TypeScript files. */
export const linkProblems = (
  { file, content }: Doc,
  targets: readonly LinkTarget[],
): readonly Problem[] => {
  const problemWith = (href: string): string | undefined => {
    if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return undefined;
    const [target, anchor] = href.split("#", 2);
    if (target === "/") return undefined;
    const url = target.replace(/(.)\/$/, "$1");
    const linkedFile = target === "" ? file : path.join(path.dirname(file), target);
    const page = targets.find((page) =>
      target.startsWith("/") ? page.url === url : page.file === linkedFile,
    );
    if (page === undefined) return "no such page (use /docs/... or a path to an .mdx file)";
    if (anchor && !page.anchors.has(anchor)) return `no heading "${anchor}" on ${page.url}`;
    return undefined;
  };

  const links = file.endsWith(".mdx") ? linksInMdx(content) : linksInCode(content);
  return links.flatMap(({ href, line }) => {
    const problem = problemWith(href);
    return problem ? [{ file, line, message: `${href}: ${problem}` }] : [];
  });
};
