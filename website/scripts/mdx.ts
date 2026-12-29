/** Reads MDX for the checks. */
import type { Root } from "mdast";
import { remark } from "remark";
import remarkMdx from "remark-mdx";
import { visit } from "unist-util-visit";

export const parseMdx = (mdx: string): Root => remark().use(remarkMdx).parse(mdx);

export type CodeBlock = {
  readonly lang: string;
  /** Everything after the language: `twoslash title="store.ts"`. */
  readonly meta: string;
  readonly title: string | undefined;
  readonly code: string;
  /** The line of the opening fence. */
  readonly line: number;
};

export const codeBlocks = (mdx: string): readonly CodeBlock[] => {
  const blocks: CodeBlock[] = [];
  visit(parseMdx(mdx), "code", (node) => {
    const meta = node.meta ?? "";
    blocks.push({
      lang: node.lang ?? "",
      meta,
      title: meta.match(/\btitle="([^"]*)"/)?.[1],
      code: node.value,
      line: node.position?.start.line ?? 1,
    });
  });
  return blocks;
};

export const hasFlag = ({ meta }: CodeBlock, flag: string): boolean =>
  meta.split(/\s+/).includes(flag);

/** The code that a reader sees: without the parts that twoslash directives hide. */
export const visibleCode = (code: string): string => {
  const shown = code.split(/^\/\/ ---cut(?:-before)?---[^\n]*\n?/m).at(-1) ?? "";
  return shown
    .split(/^\/\/ ---cut-after---/m)[0]
    .replace(/^\/\/ ---cut-start---[\s\S]*?^\/\/ ---cut-end---[^\n]*\n?/gm, "");
};
