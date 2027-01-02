import { codeBlocks, hasFlag, visibleCode } from "../mdx";
import { comparable, declarationsIn, type EntryDeclarations } from "../signatures";
import type { Doc, Problem } from "./problem";

/**
 * Differences between the signatures on a Reference page and the declarations of ../src.
 * A partial page does not have to print every export.
 */
export const signatureProblems = (
  { file, content }: Doc,
  { exported, internal }: EntryDeclarations,
  { partial = false }: { readonly partial?: boolean } = {},
): readonly Problem[] => {
  const blocks = codeBlocks(content).filter((block) => hasFlag(block, "signature"));
  const inBlocks = (select: (code: string) => string) =>
    blocks.flatMap(({ code, line }) =>
      declarationsIn(select(code)).map(([name, text]) => ({ name, text: comparable(text), line })),
    );
  const printed = inBlocks(visibleCode);
  // Hidden helper types too: the visible signature is checked against them.
  const hidden = inBlocks((code) => code).filter(({ name }) => internal.has(name));

  const differing = [...printed, ...hidden]
    .filter(({ name, text }) => {
      const declared = exported.get(name) ?? internal.get(name) ?? [];
      return !declared.map(comparable).includes(text);
    })
    .map(({ name, line }) => ({
      file,
      line,
      message: `the signature of ${name} differs from ../src`,
    }));

  const incomplete = [...exported].flatMap(([name, texts]) => {
    const shown = printed.filter((signature) => signature.name === name);
    if (partial && shown.length === 0) return [];
    const missing = texts.filter((text) => !shown.some((s) => s.text === comparable(text)));
    // Types that katha does not export are printed if a visible signature uses them.
    const unprinted = [...internal.keys()].filter(
      (helper) =>
        texts.some((text) => new RegExp(`\\b${helper}\\b`).test(text)) &&
        !printed.some((signature) => signature.name === helper),
    );
    return [
      ...(shown.length !== texts.length || missing.length > 0
        ? [
            `${name} has ${texts.length} signature(s), the page prints ${texts.length - missing.length} of them in ${shown.length} block(s)`,
          ]
        : []),
      ...unprinted.map((helper) => `${name} uses ${helper}, which the page does not print`),
      ...(new RegExp(`^#+ ${name}$`, "m").test(content) ? [] : [`no heading for ${name}`]),
    ].map((message) => ({ file, message }));
  });

  return [...differing, ...incomplete];
};
