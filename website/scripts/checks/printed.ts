import { codeBlocks, visibleCode } from "../mdx";
import type { PrintedFile } from "../printed";
import type { Problem } from "./problem";

/** Code without imports, doc comments and layout, for comparison. */
const significant = (code: string): string =>
  code
    .replace(/^import[\s\S]*?from ".*";$/gm, "")
    .replace(/\/\*\*[\s\S]*?\*\//g, "")
    .replace(/,(\s*[)}\]])/g, "$1")
    .replace(/\s+/g, "");

/**
 * Printed code blocks that differ from their snippet. A block can print a part of the snippet.
 * `read` returns undefined for a file that does not exist.
 */
export const printedProblems = (
  printed: readonly PrintedFile[],
  read: (file: string) => string | undefined,
): readonly Problem[] =>
  printed.flatMap(({ page, title, snippet, block: nth }): readonly Problem[] => {
    const content = read(page);
    const code = read(snippet);
    if (content === undefined || code === undefined) {
      const missing = content === undefined ? page : snippet;
      return [{ file: "scripts/printed.ts", message: `${missing} does not exist` }];
    }
    const titled = codeBlocks(content).filter((block) => block.title === title);
    const blocks = nth === undefined ? titled : titled.slice(nth - 1, nth);
    if (blocks.length === 0) return [{ file: page, message: `no code block titled ${title}` }];
    return blocks
      .filter((block) => {
        const text = significant(visibleCode(block.code));
        return text === "" || !significant(code).includes(text);
      })
      .map(({ line }) => ({
        file: page,
        line,
        message: `the ${title} block differs from ${snippet}`,
      }));
  });
