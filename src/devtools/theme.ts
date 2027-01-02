/**
 * The look every katha devtool shares — the shell, the debugger, the
 * query inspector — so their tabs read as one tool. Each element adds these to
 * its own `static styles`.
 *
 * @module
 */

import { type CSSResult, css } from "lit";

/** Palette and base typography, as custom properties on `:host`. */
export const devtoolsTokens: CSSResult = css`
  :host {
    --bg: #16181d;
    --bg2: #1d2027;
    --bg3: #262a33;
    --line: #2f3440;
    --fg: #d7dae0;
    --dim: #7d8590;
    --accent: #7aa2f7;
    --green: #9ece6a;
    --red: #f7768e;
    --amber: #e0af68;
    --purple: #bb9af7;
    --cyan: #7dcfff;
    --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    font: 12px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    color: var(--fg);
  }
  * { box-sizing: border-box; }
`;

/** Buttons, inputs and the small utility classes of a devtool's content. */
export const devtoolsControls: CSSResult = css`
  .mono { font-family: var(--mono); }
  .dim { color: var(--dim); }
  .grow { flex: 1; }
  button, .btn {
    font: inherit; color: var(--fg); background: var(--bg3); border: 1px solid var(--line);
    border-radius: 4px; padding: 2px 8px; cursor: pointer; white-space: nowrap;
  }
  button:hover:not(:disabled), .btn:hover { border-color: var(--accent); }
  button:disabled { opacity: .4; cursor: default; }
  button.primary { background: #2b3a5c; border-color: #3d5287; }
  input, select, textarea {
    font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line);
    border-radius: 4px; padding: 3px 6px;
  }
  input:focus, textarea:focus, select:focus { outline: none; border-color: var(--accent); }
  :is(button, input, select, textarea):focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  /* iOS zooms the page when a field with smaller text gets focus. */
  @media (pointer: coarse) {
    input, select, textarea { font-size: 16px; }
  }
`;
