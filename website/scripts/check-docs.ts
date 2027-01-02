/**
 * Compiles every MDX file, which type-checks the examples, then runs the checks in checks/.
 * Reads source files only, so it can run beside `next dev` and `next build`.
 *
 * Unfinished pages are a warning, or an error with --strict.
 */
import { glob, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadDefinitions } from "../lib/link-card";
import { sidebarTree } from "../lib/sidebar";
import { source } from "../lib/source";
import { definitionProblems, descriptionProblems } from "./checks/cards";
import { integrationTabProblems, uncheckedExamples, unfinishedPages } from "./checks/examples";
import { linkProblems } from "./checks/links";
import { printedProblems } from "./checks/printed";
import { type Doc, format, type Problem } from "./checks/problem";
import { sidebarProblems } from "./checks/sidebar";
import { signatureProblems } from "./checks/signatures";
import { printedFiles } from "./printed";
import { loadDeclarations, partialPages } from "./signatures";

process.chdir(path.resolve(import.meta.dirname, ".."));

const read = async (pattern: string): Promise<readonly Doc[]> => {
  const files = (await Array.fromAsync(glob(pattern))).sort();
  return Promise.all(files.map(async (file) => ({ file, content: await readFile(file, "utf8") })));
};

const pages = await Promise.all(
  source.getPages().map(async (page) => {
    const { toc } = await page.data.load();
    return {
      url: page.url,
      file: path.join("content/docs", page.path),
      description: page.data.description,
      anchors: new Set(toc.map((item) => item.url.slice(1))),
    };
  }),
);

/** Pages outside the docs that the docs link to. */
const examples = (await read("app/examples/*/page.tsx")).map(({ file }) => ({
  url: path.dirname(file).replace(/^app/, ""),
  file,
  anchors: new Set<string>(),
}));

/** MDX that components import. */
const fragments = await read("content/*.mdx");
for (const { file } of fragments) await import(pathToFileURL(file).href);

const mdx = [...(await read("content/docs/**/*.mdx")), ...fragments];
const code = await read("{app,components,content,lib,snippets}/**/*.{ts,tsx,mts,css}");
const files = new Map([...mdx, ...code].map(({ file, content }) => [file, content]));
const declarations = await loadDeclarations();

const problems: readonly Problem[] = [
  ...[...mdx, ...code].flatMap((doc) => linkProblems(doc, [...pages, ...examples])),
  ...mdx.flatMap(uncheckedExamples),
  ...mdx.flatMap(integrationTabProblems),
  ...printedProblems(printedFiles, (file) => files.get(file)),
  ...[...declarations].flatMap(([entry, declared]) => {
    const file = `content/docs/reference/${entry}.mdx`;
    return signatureProblems({ file, content: files.get(file) ?? "" }, declared, {
      partial: partialPages.has(entry),
    });
  }),
  ...sidebarProblems(pages, sidebarTree(source.getPageTree())),
  ...descriptionProblems(pages),
  ...definitionProblems("content/docs/reference/glossary.mdx", await loadDefinitions()),
];
const unfinished = mdx.flatMap(unfinishedPages);

for (const problem of problems) console.error(format(problem));
for (const problem of unfinished) console.warn(`Warning: ${format(problem)}`);
console.log(`${pages.length} page(s), ${problems.length} problem(s)`);
const strict = process.argv.includes("--strict");
if (problems.length > 0 || (strict && unfinished.length > 0)) process.exitCode = 1;
