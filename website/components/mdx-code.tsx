import * as Twoslash from "fumadocs-twoslash/ui";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { ComponentProps } from "react";

/** Types open on hover or click. Without this, every identifier is a tab stop. */
function PopupTrigger(props: ComponentProps<typeof Twoslash.PopupTrigger>) {
  return <Twoslash.PopupTrigger {...props} tabIndex={-1} />;
}

/** What Markdown and checked examples need. Has no demos, whose code would load with the page. */
export const codeComponents = { ...defaultMdxComponents, ...Twoslash, PopupTrigger };
