import type { Node, Root } from "fumadocs-core/page-tree";
import { expect, test } from "vitest";
import { maxCardText } from "../../lib/card-text";
import { readModule } from "../signatures";
import { definitionProblems, descriptionProblems } from "./cards";
import { integrationTabProblems, uncheckedExamples, unfinishedPages } from "./examples";
import { linkProblems } from "./links";
import { printedProblems } from "./printed";
import { format, type Problem } from "./problem";
import { sidebarProblems } from "./sidebar";
import { signatureProblems } from "./signatures";

const file = "content/docs/a.mdx";
const block = (meta: string, code: string) => `\`\`\`${meta}\n${code}\n\`\`\`\n`;
const lines = (problems: readonly Problem[]) => problems.map(format);

test("format", () => {
  expect(format({ file, line: 3, message: "is wrong" })).toBe(`${file}:3 is wrong`);
  expect(format({ file, message: "is wrong" })).toBe(`${file} is wrong`);
});

test("examples without type checking", () => {
  const content =
    block("ts", "a") +
    block("tsx twoslash", "// @ts-ignore\na") +
    block("ts twoslash", "a") +
    block("bash", "a");
  expect(lines(uncheckedExamples({ file, content }))).toEqual([
    `${file}:1 code block: add "twoslash"`,
    `${file}:4 code block: @ts-ignore hides type errors`,
  ]);
});

test("integration tabs", () => {
  const good =
    "<IntegrationTabs>\n<ReactExample>\n\na\n\n</ReactExample>\n<LitExample>\n\na\n\n</LitExample>\n</IntegrationTabs>\n";
  expect(integrationTabProblems({ file, content: good })).toEqual([]);
  const half = "<IntegrationTabs>\n<ReactExample>\n\na\n\n</ReactExample>\n</IntegrationTabs>\n";
  expect(integrationTabProblems({ file, content: half })).toHaveLength(1);
  const plain = '<Tabs items={["React", "Lit"]}>\n\na\n\n</Tabs>\n';
  expect(integrationTabProblems({ file, content: plain })).toHaveLength(1);
  const other = '<Tabs items={["npm", "Deno"]}>\n\na\n\n</Tabs>\n';
  expect(integrationTabProblems({ file, content: other })).toEqual([]);
});

test("unfinished pages", () => {
  expect(unfinishedPages({ file, content: "<BeingWritten />" })).toHaveLength(1);
  expect(unfinishedPages({ file, content: "done" })).toEqual([]);
});

const targets = [
  { url: "/docs/a", file, anchors: new Set(["one"]) },
  { url: "/docs/b", file: "content/docs/b.mdx", anchors: new Set(["two"]) },
];

test.each([
  "[x](/docs/b#two)",
  "[x](/docs/b/)",
  "[x](#one)",
  "[x](./b.mdx#two)",
  "[x](https://example.com)",
  "[x](/)",
  '<Card href="/docs/b" />',
  block("ts", 'const a = "/docs/nope";'),
])("a link that works: %s", (content) => {
  expect(linkProblems({ file, content }, targets)).toEqual([]);
});

test.each([
  ["[x](/docs/nope)", "/docs/nope: no such page"],
  ["[x](/docs/b#nope)", '/docs/b#nope: no heading "nope" on /docs/b'],
  ["[x](#nope)", '#nope: no heading "nope" on /docs/a'],
  ["[x](./nope.mdx)", "./nope.mdx: no such page"],
  ["[x]: /docs/nope", "/docs/nope: no such page"],
  ['<Card href="nope" />', "nope: no such page"],
  ['<Card href="/docs/nope" />', "/docs/nope: no such page"],
  ['<Cards items={["/docs/nope"]} />', "/docs/nope: no such page"],
])("a broken link: %s", (content, message) => {
  const problems = linkProblems({ file, content: `text\n\n${content}` }, targets);
  expect(problems).toHaveLength(1);
  expect(problems[0].message).toContain(message);
  expect(problems[0].line).toBe(3);
});

test("a broken link in a component", () => {
  const doc = { file: "components/a.tsx", content: 'const a = 1;\nconst b = "/docs/nope";' };
  expect(linkProblems(doc, targets)).toMatchObject([{ file: "components/a.tsx", line: 2 }]);
});

test("printed files", () => {
  const entry = { page: "page.mdx", title: "a.ts", snippet: "snippets/a.ts" };
  const check = (page: string | undefined, snippet: string | undefined) =>
    printedProblems([entry], (name) => (name === entry.page ? page : snippet)).map(
      ({ message }) => message,
    );
  const code = 'import { x } from "x";\n\n/** Doc. */\nconst a = f(\n  1,\n);\nconst b = 2;\n';
  const page = block(
    'ts title="a.ts" twoslash',
    "const hidden = 0;\n// ---cut---\nconst a = f(1);",
  );
  const differs = "the a.ts block differs from snippets/a.ts";
  expect(check(page, code)).toEqual([]);
  expect(check(page, "const a = f(2);")).toEqual([differs]);
  expect(check(page + block('ts title="a.ts"', "const a = f(3);"), code)).toEqual([differs]);
  expect(check(block('ts title="a.ts"', "// ---cut---"), code)).toEqual([differs]);
  expect(check("text", code)).toEqual(["no code block titled a.ts"]);
  expect(check(undefined, code)).toEqual(["page.mdx does not exist"]);
  expect(check(page, undefined)).toEqual(["snippets/a.ts does not exist"]);

  const steps = block('ts title="a.ts"', "const a = 0;") + page;
  const read = (name: string) => (name === entry.page ? steps : code);
  expect(printedProblems([entry], read)).toHaveLength(1);
  expect(printedProblems([{ ...entry, block: 1 }], read)).toHaveLength(1);
  expect(printedProblems([{ ...entry, block: 2 }], read)).toEqual([]);
  expect(printedProblems([{ ...entry, block: 3 }], read)).toHaveLength(1);
});

test("signatures", () => {
  const declared = readModule(
    new Map([
      [
        "a",
        "interface Helper {}\nexport declare function f(a: Helper): void;\nexport declare function f(): void;",
      ],
    ]),
    "a",
  );
  const check = (content: string) =>
    signatureProblems({ file, content }, declared).map(({ message }) => message);
  const signature = (code: string) => block("ts twoslash signature", code);
  const helper = signature("interface Helper {}");
  const one = "declare function f(a: Helper): void;";
  const two = "declare function f(): void;";

  expect(check(`## f\n\n${signature(`${one}\n${two}`)}${helper}`)).toEqual([]);
  expect(check(`${signature(`${one}\n${two}`)}${helper}`)).toEqual(["no heading for f"]);
  expect(check(`## f\n\n${signature(`${one}\n${two}`)}`)).toEqual([
    "f uses Helper, which the page does not print",
  ]);
  expect(check(`## f\n\n${signature(one)}${helper}`)).toEqual([
    "f has 2 signature(s), the page prints 1 of them in 1 block(s)",
  ]);
  expect(
    check(`## f\n\n${signature(`${one}\n${two}`)}${signature("interface Helper { a: 1 }")}`),
  ).toContain("the signature of Helper differs from ../src");
  const hidden = signature(`interface Helper { a: 1 }\n// ---cut---\n${one}\n${two}`);
  expect(check(`## f\n\n${hidden}${helper}`)).toEqual([
    "the signature of Helper differs from ../src",
  ]);
});

test("signatures of a partial page", () => {
  const declared = readModule(
    new Map([["a", "export declare function f(): void;\nexport declare function g(): void;"]]),
    "a",
  );
  const check = (code: string, partial: boolean) =>
    signatureProblems(
      { file, content: `## f\n\n${block("ts twoslash signature", code)}` },
      declared,
      { partial },
    ).map(({ message }) => message);
  const f = "declare function f(): void;";

  expect(check(f, true)).toEqual([]);
  expect(check(f, false)).not.toEqual([]);
  expect(check("declare function f(): number;", true)).not.toEqual([]);
});

test("sidebar", () => {
  const page = (url: string): Node => ({ type: "page", name: url, url });
  const tree = (...children: Node[]): Root => ({ name: "", children });
  const pages = [
    { url: "/docs/a", file },
    { url: "/docs/b", file: "content/docs/b.mdx" },
  ];
  const folder: Node = {
    type: "folder",
    name: "",
    index: { type: "page", name: "", url: "/docs/a" },
    children: [page("/docs/b")],
  };
  expect(sidebarProblems(pages, tree(folder))).toEqual([]);
  expect(sidebarProblems(pages, tree(page("/docs/a")))).toMatchObject([
    { file: "content/docs/b.mdx", message: expect.stringContaining("not in the sidebar") },
  ]);
  expect(sidebarProblems(pages, tree(folder, page("/docs/b")))).toMatchObject([
    { message: "in the sidebar 2 times" },
  ]);
});

test("card texts", () => {
  const messages = (description: string | undefined) =>
    descriptionProblems([{ file, description }]).map(({ message }) => message);
  expect(messages("x".repeat(maxCardText))).toEqual([]);
  expect(messages("x".repeat(maxCardText + 1))[0]).toContain("has 161 characters");
  expect(messages(undefined)).toEqual(["the description is missing"]);
  expect(messages(" ")).toEqual(["the description is missing"]);
  expect(messages("`x`")[0]).toContain("has a backtick");
  expect(definitionProblems(file, [{ term: "Store", text: "" }])).toEqual([
    { file, message: "the definition of Store is missing" },
  ]);
});
