import { expect, test } from "vitest";
import { comparable, declarationsIn, readModule } from "./signatures";

const names = (code: string) => declarationsIn(code).map(([name]) => name);

test("reads every kind of declaration", () => {
  expect(
    names(`
      import type { X } from "x";
      export declare function f(): void;
      interface I<S extends { a: { b: X } }> { s: S }
      type T = { a: 1 };
      declare class C {}
      export declare const c: number;
    `),
  ).toEqual(["f", "I", "T", "C", "c"]);
});

test("a quote in a comment does not hide the next declaration", () => {
  expect(names("// don't\ntype A = 1;\n/* it's */\ntype B = 2;")).toEqual(["A", "B"]);
});

test("leaves out comments, export and private members, and keeps strings", () => {
  const [[, text]] = declarationsIn(
    'export declare class C { /** doc */ private x; url: "https://a/*b*/"; }',
  );
  expect(comparable(text)).toBe('declareclassC{url:"https://a/*b*/"}');
});

test("layout does not matter, and types do", () => {
  const one = "type A =\n  | { a: 1; }\n  | 2;";
  expect(comparable(one)).toBe(comparable("type A = { a: 1 } | 2"));
  expect(comparable("function f(a: 1,): void;")).toBe(comparable("function f(a: 1): void"));
  expect(comparable(one)).not.toBe(comparable("type A = { a: 1 } | 3"));
});

test("code that does not parse is an error", () => {
  expect(() => declarationsIn("export interface {")).toThrow("Unexpected token");
});

test("follows re-exports, and keeps overloads and internal types apart", () => {
  const modules = new Map([
    ["index", 'export { f, type T } from "./other.ts";\nexport {};'],
    [
      "other",
      "interface Helper {}\nexport declare function f(a: Helper): void;\nexport declare function f(): void;\nexport type T = 1;\nexport type Unused = 2;",
    ],
  ]);
  const { exported, internal } = readModule(modules, "index");
  expect([...exported.keys()]).toEqual(["f", "T"]);
  expect(exported.get("f")).toHaveLength(2);
  expect([...internal.keys()]).toEqual(["Helper"]);
});

test("resolves a re-export from the folder of the module that contains it", () => {
  const modules = new Map([
    ["index", 'export { a } from "./tools/one.ts";'],
    ["tools/one", 'export { a } from "./two.ts";'],
    ["tools/two", 'export { a } from "../three.ts";'],
    ["three", "export declare const a: 1;"],
  ]);
  expect([...readModule(modules, "index").exported.keys()]).toEqual(["a"]);
});

test.each([
  ['export * from "./a.ts";', "cannot read the statement"],
  ['export { a as b } from "./a.ts";', "cannot read the statement"],
  ['export { missing } from "./a.ts";', 'cannot read the export "missing"'],
])("%s is an error", (code, message) => {
  const modules = new Map([
    ["index", code],
    ["a", "export type a = 1;"],
  ]);
  expect(() => readModule(modules, "index")).toThrow(message);
});
