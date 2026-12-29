/**
 * Turbopack cannot parse decorators on `accessor` fields, which ../src/query-devtools.ts uses.
 * This loader compiles that file with esbuild first. See next.config.mjs.
 */
const { transform } = require("esbuild");

module.exports = function decoratorsLoader(source) {
  const done = this.async();
  transform(source, {
    loader: "ts",
    target: "es2022",
    sourcefile: this.resourcePath,
    tsconfigRaw: {
      compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false },
    },
  }).then(
    ({ code }) => done(null, code),
    (error) => done(error),
  );
};
