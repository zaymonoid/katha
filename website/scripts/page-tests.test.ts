import { expect, test } from "vitest";
import { filesIn, pageTests } from "./page-tests";

const block = (meta: string, code: string) => `\`\`\`ts ${meta}\n${code}\n\`\`\`\n`;

test("finds a test whether twoslash or the title comes first", () => {
  const code = "// @filename: a.test.ts\ntest";
  const mdx = block('twoslash title="a.test.ts"', code) + block('title="a.test.ts" twoslash', code);
  expect(pageTests("page.mdx", mdx)).toHaveLength(2);
});

test("ignores blocks that are not tests", () => {
  expect(pageTests("page.mdx", block('twoslash title="a.ts"', "a"))).toEqual([]);
});

test("a test without its file name is an error", () => {
  expect(() => pageTests("page.mdx", block('title="a.test.ts"', "test"))).toThrow(
    'page.mdx:1 the block a.test.ts needs "// @filename: a.test.ts"',
  );
});

test("splits a block into files, without cut directives", () => {
  const code = "// @filename: a.ts\na\n// @filename: a.test.ts\n// ---cut---\nb";
  expect(filesIn(code)).toEqual([
    ["a.ts", "a\n"],
    ["a.test.ts", "b"],
  ]);
});
