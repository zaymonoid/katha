import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig } from "fumadocs-mdx/config";
import { transformerTwoslash } from "fumadocs-twoslash";
import tsconfig from "./tsconfig.json" with { type: "json" };

// Examples resolve katha and its dependencies the same way the site does: katha from ../src, and
// one copy of effect from node_modules.
const { paths, lib, experimentalDecorators, useDefineForClassFields, allowImportingTsExtensions } =
  tsconfig.compilerOptions;

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: { light: "github-light", dark: "github-dark-default" },
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        // No types cache: it would miss changes in ../src.
        transformerTwoslash({
          twoslashOptions: {
            compilerOptions: {
              paths,
              lib,
              experimentalDecorators,
              useDefineForClassFields,
              allowImportingTsExtensions,
              noEmit: true,
              types: ["react"],
            },
          },
        }),
      ],
    },
  },
});
