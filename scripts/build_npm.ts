import { build, emptyDir } from "@deno/dnt";

await emptyDir("./npm");

await build({
  entryPoints: [
    "./src/index.ts",
    { name: "./lit", path: "./src/lit.ts" },
    { name: "./react", path: "./src/react.ts" },
    { name: "./query", path: "./src/query.ts" },
    { name: "./query-devtools", path: "./src/query-devtools.ts" },
    { name: "./devtools", path: "./src/devtools.ts" },
    { name: "./devtools-panel", path: "./src/devtools-panel.ts" },
    { name: "./devtools-shell", path: "./src/devtools-shell.ts" },
  ],
  outDir: "./npm",
  shims: {},
  scriptModule: false,
  typeCheck: false,
  test: false,
  compilerOptions: {
    lib: ["ESNext", "DOM", "DOM.Iterable"],
    target: "Latest",
    experimentalDecorators: true,
    useDefineForClassFields: false,
  },
  // use-sync-external-store needs no mapping: dnt adds it to dependencies
  // from the import, and postBuild drops it there since it's declared a peer.
  mappings: {
    "npm:react@^18.0.0": { name: "react", version: "^18.0.0 || ^19.0.0", peerDependency: true },
    "npm:lit@^3.0.0": { name: "lit", version: "^3.0.0", peerDependency: true },
  },
  package: {
    name: "@zaymonoid/katha",
    version: Deno.args[0] ?? JSON.parse(Deno.readTextFileSync("deno.json")).version,
    description: "Saga-pattern state management built on Effect-TS structured concurrency",
    license: "MIT",
    repository: {
      type: "git",
      url: "git+https://github.com/ZaymonFC/katha.git",
    },
    dependencies: {
      effect: "^4.0.0",
      "fast-equals": "^6.0.0",
    },
    peerDependencies: {
      react: "^18.0.0 || ^19.0.0",
      lit: "^3.0.0",
      // Only needed by @zaymonoid/katha/react. Optional so npm doesn't pull it
      // (and through its required react peer, React) into Lit-only installs.
      "use-sync-external-store": "^1.2.0",
    },
    peerDependenciesMeta: {
      react: { optional: true },
      lit: { optional: true },
      "use-sync-external-store": { optional: true },
    },
    publishConfig: {
      access: "public",
    },
  },
  postBuild() {
    Deno.copyFileSync("LICENSE", "npm/LICENSE");
    Deno.copyFileSync("README.md", "npm/README.md");
    Deno.copyFileSync("CHANGELOG.md", "npm/CHANGELOG.md");

    // dnt auto-adds peer deps to dependencies too — remove the duplicates
    const pkgPath = "npm/package.json";
    const pkg = JSON.parse(Deno.readTextFileSync(pkgPath));
    for (const name of Object.keys(pkg.peerDependencies ?? {})) {
      delete pkg.dependencies?.[name];
    }
    // Pulled in by react.ts's @ts-types directive, but only needed to build:
    // the emitted .d.ts doesn't reference it.
    delete pkg.dependencies?.["@types/use-sync-external-store"];
    Deno.writeTextFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  },
});
