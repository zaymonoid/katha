import { expect, test } from "vitest";
import { codeBlocks, hasFlag, visibleCode } from "./mdx";

const fence = "```";

test("reads a block whatever the order of its meta", () => {
  const mdx = [
    "---",
    'title: "Page"',
    "---",
    "",
    `${fence}ts title="a.test.ts" twoslash`,
    "one",
    fence,
    "",
    `${fence}tsx twoslash title="b.tsx"`,
    "two",
    fence,
  ].join("\n");
  const blocks = codeBlocks(mdx);
  expect(blocks.map(({ lang, title, code, line }) => ({ lang, title, code, line }))).toEqual([
    { lang: "ts", title: "a.test.ts", code: "one", line: 5 },
    { lang: "tsx", title: "b.tsx", code: "two", line: 9 },
  ]);
  expect(blocks.every((block) => hasFlag(block, "twoslash"))).toBe(true);
});

test("reads a block inside a component and a list", () => {
  const mdx = `<Box>\n\n${fence}ts\none\n${fence}\n\n</Box>\n\n- item\n\n  ${fence}ts\n  two\n  ${fence}\n`;
  expect(codeBlocks(mdx).map(({ code }) => code)).toEqual(["one", "two"]);
});

test("does not read a fence inside another fence", () => {
  const mdx = `${fence}\`\`md\n${fence}ts\none\n${fence}\n${fence}\`\`\n`;
  expect(codeBlocks(mdx).map(({ lang }) => lang)).toEqual(["md"]);
});

test("a flag is a whole word", () => {
  const [block] = codeBlocks(`${fence}ts title="twoslash.ts"\n${fence}`);
  expect(hasFlag(block, "twoslash")).toBe(false);
});

test("visible code leaves out what twoslash directives hide", () => {
  const code = [
    "hidden",
    "// ---cut---",
    "a",
    "// ---cut-start---",
    "hidden",
    "// ---cut-end---",
    "b",
    "// ---cut-after---",
    "hidden",
  ].join("\n");
  expect(visibleCode(code)).toBe("a\nb\n");
  expect(visibleCode("all")).toBe("all");
});
