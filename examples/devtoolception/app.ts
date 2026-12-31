/**
 * katha devtoolception — the debugger, debugged by itself.
 *
 * Each debugger is named for what it debugs. The bottom shell debugs the app;
 * the top shell debugs the bottom one.
 */

import { startDemoApp } from "@katha-examples/demo-app";
import { makeDebugger } from "@zaymonoid/katha/debugger";
import {
  ensureDevtoolsShell,
  type KathaDevtoolsShell,
  mountDevtool,
} from "@zaymonoid/katha/devtools-shell";
import { makeQueryInspector } from "@zaymonoid/katha/query-inspector";

/** Debugs `appDebugger`: everything in the bottom shell's Debugger tab. */
const debuggerForDebugger = makeDebugger();
/** Debugs the bottom shell itself: which tab it shows. */
const debuggerForShell = makeDebugger();
/** Debugs the demo app. */
const appDebugger = makeDebugger({ instrumentSelf: debuggerForDebugger.instrument });

const store = startDemoApp({ instrument: appDebugger.layer, title: "devtoolception" });

// The normal shell, at the bottom, debugging the app.
const appShell = ensureDevtoolsShell();
appShell.instrument = debuggerForShell.instrument;
mountDevtool(appDebugger);
mountDevtool(makeQueryInspector({ store }));
appShell.open = true;

// A second shell, docked at the top, debugging the bottom one.
// No `data-katha-devtools-shell` attribute, so `mountDevtool` never finds
// it; its own storage key, so the two shells keep their own prefs.
const devtoolsShell = document.createElement("katha-devtools-shell") as KathaDevtoolsShell;
devtoolsShell.setAttribute("storage-key", "@zaymonoid/katha/devtoolception-shell");
devtoolsShell.setAttribute("position", "top");
devtoolsShell.setAttribute("button-position", "top-right");
devtoolsShell.setAttribute("open", "");
document.body.append(devtoolsShell);
devtoolsShell.mount({
  ...debuggerForDebugger,
  id: "debugger-for-debugger",
  title: "Debugger for debugger",
});
devtoolsShell.mount({
  ...debuggerForShell,
  id: "debugger-for-shell",
  title: "Debugger for shell",
  order: 1,
});
