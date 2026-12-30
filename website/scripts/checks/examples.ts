import { visit } from "unist-util-visit";
import { codeBlocks, hasFlag, parseMdx } from "../mdx";
import type { Doc, Problem } from "./problem";

/** TypeScript blocks that skip type checking, and directives that hide type errors. */
export const uncheckedExamples = ({ file, content }: Doc): readonly Problem[] =>
  codeBlocks(content)
    .filter(({ lang }) => /^(tsx?|jsx?|typescript|javascript)$/.test(lang))
    .flatMap((block) => {
      const hidden = block.code.match(/@(noErrors|ts-ignore|ts-nocheck)\b/)?.[0];
      return [
        ...(hasFlag(block, "twoslash") ? [] : ['code block: add "twoslash"']),
        ...(hidden ? [`code block: ${hidden} hides type errors`] : []),
      ].map((message) => ({ file, line: block.line, message }));
    });

/** React and Lit examples in plain tabs, and IntegrationTabs without one example of each. */
export const integrationTabProblems = ({ file, content }: Doc): readonly Problem[] => {
  const problems: Problem[] = [];
  visit(parseMdx(content), "mdxJsxFlowElement", (node) => {
    const line = node.position?.start.line;
    if (node.name === "Tabs") {
      const items = JSON.stringify(node.attributes);
      if (/\bReact\b/.test(items) && /\bLit\b/.test(items)) {
        problems.push({ file, line, message: "React and Lit tabs: use <IntegrationTabs>" });
      }
    }
    if (node.name === "IntegrationTabs") {
      const names = node.children.map((child) => ("name" in child ? child.name : child.type));
      if (names.join() !== "ReactExample,LitExample") {
        const message = "<IntegrationTabs>: needs one <ReactExample>, then one <LitExample>";
        problems.push({ file, line, message });
      }
    }
  });
  return problems;
};

export const unfinishedPages = ({ file, content }: Doc): readonly Problem[] =>
  content.includes("<BeingWritten />") ? [{ file, message: "still being written" }] : [];
