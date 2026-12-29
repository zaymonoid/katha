import { maxCardText } from "../../lib/card-text";
import type { Problem } from "./problem";

/** Why a text does not work on the card that a link shows, or undefined when the text is fine. */
const cardProblem = (text: string | undefined): string | undefined => {
  if (!text?.trim()) return "is missing";
  if (text.length <= maxCardText) return undefined;
  return `has ${text.length} characters, and a link's card has room for ${maxCardText}`;
};

export const descriptionProblems = (
  pages: readonly { readonly file: string; readonly description?: string }[],
): readonly Problem[] =>
  pages.flatMap(({ file, description }) => {
    const problem =
      cardProblem(description) ??
      (description?.includes("`") ? "has a backtick, which the page header prints" : undefined);
    return problem ? [{ file, message: `the description ${problem}` }] : [];
  });

export const definitionProblems = (
  file: string,
  definitions: readonly { readonly term: string; readonly text: string }[],
): readonly Problem[] =>
  definitions.flatMap(({ term, text }) => {
    const problem = cardProblem(text);
    return problem ? [{ file, message: `the definition of ${term} ${problem}` }] : [];
  });
