/**
 * The declarations of every katha entry point, compiled from ../src. The check compares them with the
 * signatures printed on the Reference pages.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseSync } from "rolldown/utils";

/** Entry points by the name of their Reference page. */
const entryPoints = {
  katha: "index",
  react: "react",
  lit: "lit",
  query: "query",
  debugger: "debugger",
  "query-inspector": "query-inspector",
  "devtools-shell": "devtools-shell",
} as const;
type EntryPoint = keyof typeof entryPoints;

/** Entry points that also export the parts of their own view. Their pages print the public API only. */
export const partialPages: ReadonlySet<EntryPoint> = new Set(["debugger", "devtools-shell"]);

/** Declarations by name. An overloaded function has one string for each overload. */
type Declarations = ReadonlyMap<string, readonly string[]>;
export type EntryDeclarations = {
  readonly exported: Declarations;
  /** Declarations that the exported ones refer to, but that katha does not export. */
  readonly internal: Declarations;
};

type Named = readonly [name: string, text: string];
type Statement =
  | { readonly kind: "declaration"; readonly exported: boolean; readonly named: Named }
  | { readonly kind: "reexport"; readonly names: readonly string[]; readonly from: string };

type Range = { readonly start: number; readonly end: number };

/** The code of `node` without the parts in `removed`. */
const textOf = (code: string, node: Range, removed: readonly Range[]): string => {
  let text = "";
  let from = node.start;
  for (const { start, end } of removed) {
    if (start < from || end > node.end) continue;
    text += code.slice(from, start);
    from = end;
  }
  return text + code.slice(from, node.end);
};

/** Top-level declarations and re-exports. Throws for code that the check cannot compare. */
const statements = (code: string): readonly Statement[] => {
  const { program, comments, errors } = parseSync("signatures.d.ts", code, { lang: "dts" });
  if (errors.length > 0) throw new Error(errors[0].codeframe ?? errors[0].message);

  return program.body.flatMap((node): readonly Statement[] => {
    const unreadable = () =>
      new Error(`cannot read the statement "${code.slice(node.start, node.end).slice(0, 60)}"`);
    const exported = node.type === "ExportNamedDeclaration";
    if (exported && node.source) {
      const names = node.specifiers.map(({ local, exported }) => {
        if (local.type !== "Identifier" || exported.type !== "Identifier") throw unreadable();
        if (local.name !== exported.name) throw unreadable();
        return local.name;
      });
      return [{ kind: "reexport", names, from: node.source.value }];
    }
    const declaration = exported ? node.declaration : node;
    // `export {}` marks a file without exports as a module.
    if (declaration === null && exported && node.specifiers.length === 0) return [];
    // Private members are not part of the public API.
    const hidden =
      declaration?.type === "ClassDeclaration"
        ? declaration.body.body.filter(
            (member) => "accessibility" in member && member.accessibility === "private",
          )
        : [];
    const removed = [...comments, ...hidden].sort((a, b) => a.start - b.start);
    const declared = (name: string | undefined): readonly Statement[] => {
      if (declaration === null || name === undefined) throw unreadable();
      return [{ kind: "declaration", exported, named: [name, textOf(code, declaration, removed)] }];
    };
    switch (declaration?.type) {
      case "ClassDeclaration":
      case "FunctionDeclaration":
      case "TSDeclareFunction":
      case "TSInterfaceDeclaration":
      case "TSTypeAliasDeclaration":
        return declared(declaration.id?.name);
      case "VariableDeclaration": {
        const [variable, ...others] = declaration.declarations;
        if (others.length > 0 || variable.id.type !== "Identifier") throw unreadable();
        return declared(variable.id.name);
      }
      case "ImportDeclaration":
        return [];
      default:
        throw unreadable();
    }
  });
};

/** Declarations in `code` as [name, text] pairs, without `export`, comments and private members. */
export const declarationsIn = (code: string): readonly Named[] =>
  statements(code).flatMap((statement) =>
    statement.kind === "declaration" ? [statement.named] : [],
  );

/** A declaration without layout, for comparison. */
export const comparable = (declaration: string): string =>
  declaration
    .replace(/\s+/g, "")
    .replace(/([=:(<,])\|/g, "$1")
    .replace(/,([)}\]>])/g, "$1")
    .replace(/;}/g, "}")
    .replace(/;$/, "");

const group = (pairs: readonly Named[]): Declarations => {
  const byName = new Map<string, string[]>();
  for (const [name, text] of pairs) byName.set(name, [...(byName.get(name) ?? []), text]);
  return byName;
};

const compile = async (): Promise<ReadonlyMap<string, string>> => {
  const website = path.resolve(import.meta.dirname, "..");
  const dir = await mkdtemp(path.join(tmpdir(), "katha-signatures-"));
  try {
    const project = path.join(dir, "tsconfig.json");
    await writeFile(
      project,
      JSON.stringify({
        extends: path.join(website, "tsconfig.json"),
        compilerOptions: {
          noEmit: false,
          declaration: true,
          emitDeclarationOnly: true,
          rootDir: path.resolve(website, ".."),
          outDir: path.join(dir, "out"),
          types: ["react"],
          typeRoots: [path.join(website, "node_modules/@types")],
          plugins: [],
        },
        include: [path.resolve(website, "../src/*.ts")],
        exclude: [],
      }),
    );
    const tsc = path.join(website, "node_modules/typescript/lib/tsc.js");
    await promisify(execFile)(process.execPath, [tsc, "-p", project]);
    const src = path.join(dir, "out/src");
    const files = (await readdir(src, { recursive: true })).filter((file) =>
      file.endsWith(".d.ts"),
    );
    return new Map(
      await Promise.all(
        files.map(
          async (file) =>
            [file.replace(/\.d\.ts$/, ""), await readFile(path.join(src, file), "utf8")] as const,
        ),
      ),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

/** What the module `name` declares, with the modules that it re-exports from. */
export const readModule = (
  modules: ReadonlyMap<string, string>,
  name: string,
): EntryDeclarations => {
  const code = modules.get(name);
  if (code === undefined) throw new Error(`No declarations for ${name}`);
  const exported: Named[] = [];
  const internal: Named[] = [];
  for (const statement of statements(code)) {
    if (statement.kind === "declaration") {
      (statement.exported ? exported : internal).push(statement.named);
      continue;
    }
    const source = path.posix.join(path.posix.dirname(name), statement.from.replace(/\.ts$/, ""));
    const from = readModule(modules, source);
    for (const reexported of statement.names) {
      const texts = from.exported.get(reexported);
      if (texts === undefined) throw new Error(`${name}: cannot read the export "${reexported}"`);
      for (const text of texts) exported.push([reexported, text]);
    }
    const known = new Set(internal.map(([helper]) => helper));
    for (const [helper, texts] of from.internal) {
      if (!known.has(helper)) internal.push(...texts.map((text): Named => [helper, text]));
    }
  }
  return { exported: group(exported), internal: group(internal) };
};

/** Compile ../src and return what each entry point declares. */
export const loadDeclarations = async (): Promise<ReadonlyMap<EntryPoint, EntryDeclarations>> => {
  const modules = await compile();
  return new Map(
    Object.entries(entryPoints).map(([page, name]) => [
      page as EntryPoint,
      readModule(modules, name),
    ]),
  );
};
