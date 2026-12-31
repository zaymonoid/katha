/**
 * Guards the line between core and tooling: an app that imports only the core
 * entries (`.`, `/query`, `/lit`, `/react`) must never reach the devtools model,
 * the debugger, the devtools shell or the query inspector, nor a UI library it didn't ask for.
 *
 * Walks each core entry's module graph with `deno info --json` (static
 * imports, type-only ones included, so it is stricter than a bundler) and
 * fails listing every forbidden module it reaches.
 *
 *   deno run --allow-run=deno --allow-read scripts/check_entry_graph.ts
 */

/** A core entry and the patterns no module in its graph may match. */
interface EntryRule {
  readonly entry: string;
  readonly forbidden: readonly RegExp[];
}

const TOOLING: readonly RegExp[] = [
  /\/src\/devtools\//,
  /\/src\/devtools\.ts$/,
  /\/src\/debugger\.ts$/,
  /\/src\/devtools-shell\.ts$/,
  /\/src\/query-inspector\.ts$/,
];
const LIT = /\/node_modules\/(\.deno\/)?lit[@/]/;
const REACT = /\/node_modules\/(\.deno\/)?react[@/]/;

const RULES: readonly EntryRule[] = [
  { entry: "src/index.ts", forbidden: [...TOOLING, LIT, REACT] },
  { entry: "src/query.ts", forbidden: [...TOOLING, LIT, REACT] },
  { entry: "src/lit.ts", forbidden: [...TOOLING, REACT] },
  { entry: "src/react.ts", forbidden: [...TOOLING, LIT] },
];

/** The modules in `graph` that `rule` forbids. */
const violations = (rule: EntryRule, graph: readonly string[]): readonly string[] =>
  graph.filter((specifier) => rule.forbidden.some((pattern) => pattern.test(specifier)));

const moduleGraph = async (entry: string): Promise<readonly string[]> => {
  const { code, stdout, stderr } = await new Deno.Command("deno", {
    args: ["info", "--json", entry],
  }).output();
  if (code !== 0)
    throw new Error(`deno info ${entry} failed:\n${new TextDecoder().decode(stderr)}`);
  const info: { modules: readonly { specifier: string }[] } = JSON.parse(
    new TextDecoder().decode(stdout),
  );
  return info.modules.map((m) => m.specifier);
};

const results = await Promise.all(
  RULES.map(async (rule) => ({ rule, bad: violations(rule, await moduleGraph(rule.entry)) })),
);
const failed = results.filter((r) => r.bad.length > 0);

for (const { rule, bad } of failed) {
  console.error(`✗ ${rule.entry} reaches:\n${bad.map((s) => `    ${s}`).join("\n")}`);
}
if (failed.length > 0) Deno.exit(1);
console.log(`✓ core entries reach no devtools (${RULES.map((r) => r.entry).join(", ")})`);
