/**
 * The collapsible JSON view the devtools share: rows from the pure
 * `flattenTree`, rendered with Lit. The caller owns which nodes are toggled.
 *
 * @module
 */

import { type CSSResult, css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { flattenTree, type TreeRow } from "./debugger-ui.ts";

const renderRow = (r: TreeRow, onToggle: (key: string) => void): TemplateResult =>
  html`<div class="node" style="padding-left:${r.depth * 14 + 4}px">
    ${
      r.expandable && r.depth > 0
        ? html`<button class="caret" @click=${() => onToggle(r.key)}>${r.expanded ? "▾" : "▸"}</button>`
        : html`<span class="caret"></span>`
    }
    ${r.name !== null ? html`<span class="key">${r.name}</span><span class="dim">: </span>` : nothing}
    <span class="v ${r.kind}">${r.expanded ? (r.kind === "array" ? `Array(${r.preview.slice(6, -1)})` : "{…}") : r.preview}</span>
  </div>`;

/**
 * `value` as a collapsible tree: containers shallower than `autoDepth` start
 * open, and `toggled` (keys from `onToggle`) flips a node from its default.
 */
export const renderJsonTree = (
  value: unknown,
  toggled: ReadonlySet<string>,
  autoDepth: number,
  onToggle: (key: string) => void,
): TemplateResult =>
  html`<div class="tree mono">
    ${repeat(
      flattenTree(value, toggled, autoDepth),
      (r) => r.key,
      (r) => renderRow(r, onToggle),
    )}
  </div>`;

/** Styles for {@linkcode renderJsonTree}; needs `devtoolsTokens`. */
export const jsonTreeStyles: CSSResult = css`
  .tree { font-family: var(--mono); }
  .node { display: flex; align-items: baseline; gap: 2px; white-space: nowrap; line-height: 1.6; }
  .node .caret { width: 14px; border: none; background: none; padding: 0; color: var(--dim); display: inline-block; text-align: center; cursor: pointer; }
  .node .key { color: var(--cyan); }
  .v.string { color: var(--green); }
  .v.number { color: var(--amber); }
  .v.boolean, .v.null { color: var(--purple); }
  .v.object, .v.array { color: var(--dim); }
`;
