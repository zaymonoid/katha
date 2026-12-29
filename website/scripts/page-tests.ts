import { codeBlocks } from "./mdx";

/** The files in a twoslash block: each `// @filename:` line starts one. */
export const filesIn = (code: string): readonly (readonly [name: string, text: string])[] =>
  code
    .replaceAll(/^\/\/ ---cut.*---\n/gm, "")
    .split(/^\/\/ @filename: /m)
    .slice(1)
    .map((part) => {
      const end = part.indexOf("\n");
      return [part.slice(0, end).trim(), part.slice(end + 1)] as const;
    });

/** The code blocks that `check` runs: the title ends in .test.ts or .test.tsx. */
export const pageTests = (
  page: string,
  content: string,
): readonly { readonly title: string; readonly code: string }[] =>
  codeBlocks(content).flatMap(({ title, code, line }) => {
    if (title === undefined || !/\.test\.tsx?$/.test(title)) return [];
    if (!filesIn(code).some(([name]) => name === title)) {
      throw new Error(`${page}:${line} the block ${title} needs "// @filename: ${title}"`);
    }
    return [{ title, code }];
  });
