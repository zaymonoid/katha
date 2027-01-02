import type { ShikiTransformerContext } from "@shikijs/types";
import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig } from "fumadocs-mdx/config";
import { transformerTwoslash } from "fumadocs-twoslash";
import type { Element } from "hast";
import tsconfig from "./tsconfig.json" with { type: "json" };

// Examples resolve katha and its dependencies the same way the site does: katha from ../src, and
// one copy of effect from node_modules.
const { paths, lib, experimentalDecorators, useDefineForClassFields, allowImportingTsExtensions } =
  tsconfig.compilerOptions;

/** Highlights the lines that a block names after its title, such as `{2,9-10}`. */
const highlightLines = {
  name: "highlight-lines",
  line(this: ShikiTransformerContext, node: Element, line: number) {
    const ranges = /\{([\d,-]+)\}/.exec(this.options.meta?.__raw ?? "")?.[1].split(",") ?? [];
    const named = ranges.some((range) => {
      const [from, to = from] = range.split("-").map(Number);
      return from <= line && line <= to;
    });
    if (named) this.addClassToHast(node, "highlighted");
  },
};

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: { light: "github-light", dark: "github-dark-default" },
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        highlightLines,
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
