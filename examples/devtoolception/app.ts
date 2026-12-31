/**
 * katha devtoolception — the debugger, debugged by itself.
 *
 * Each debugger is named for what it debugs. The bottom shell debugs the app;
 * the top shell debugs the bottom one.
 */

import { startDemoApp } from "@katha-examples/demo-app";
import { type KathaDebugger, mountDebugger } from "@zaymonoid/katha/debugger";
import { makeDevtools } from "@zaymonoid/katha/devtools";
import { ensureDevtoolsShell, type KathaDevtoolsShell } from "@zaymonoid/katha/devtools-shell";
import { mountQueryInspector } from "@zaymonoid/katha/query-inspector";

/** Debugs `appDevtools`: everything in the bottom shell's Debugger tab. */
const devtoolsForDevtools = makeDevtools();
/** Debugs the bottom shell itself: which tab it shows. */
const devtoolsForDevtoolsShell = makeDevtools();
/** Debugs the demo app. */
const appDevtools = makeDevtools({ instrumentSelf: devtoolsForDevtools.instrument });

const store = startDemoApp({ instrument: appDevtools.layer, title: "devtoolception" });

// The normal shell, at the bottom, debugging the app.
const appShell = ensureDevtoolsShell();
appShell.instrument = devtoolsForDevtoolsShell.instrument;
mountDebugger({ devtools: appDevtools.handle, store });
mountQueryInspector({ store });
appShell.open = true;

const debuggerElement = (props: Partial<KathaDebugger>) =>
  Object.assign(document.createElement("katha-debugger") as KathaDebugger, props);

// A second shell, docked at the top, debugging the bottom one.
// No `data-katha-devtools-shell` attribute, so `mountDevtoolsTab` never finds
// it; its own storage key, so the two shells keep their own prefs.
const devtoolsShell = document.createElement("katha-devtools-shell") as KathaDevtoolsShell;
devtoolsShell.setAttribute("storage-key", "@zaymonoid/katha/devtoolception-shell");
devtoolsShell.setAttribute("position", "top");
devtoolsShell.setAttribute("button-position", "top-right");
devtoolsShell.setAttribute("open", "");
document.body.append(devtoolsShell);
devtoolsShell.mount({
  id: "devtools-for-devtools",
  title: "Devtools for devtools",
  order: 0,
  element: debuggerElement({ devtools: devtoolsForDevtools.handle, store: appDevtools.handle }),
});
devtoolsShell.mount({
  id: "devtools-for-devtools-shell",
  title: "Devtools for devtools shell",
  order: 1,
  element: debuggerElement({ devtools: devtoolsForDevtoolsShell.handle }),
});
