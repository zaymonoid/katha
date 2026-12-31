/**
 * katha devtoolception — the store debugger, debugged by itself.
 *
 * Each debugger is named for what it debugs. The bottom frame debugs the app;
 * the top frame debugs the bottom one.
 */

import { startDemoApp } from "@katha-examples/demo-app";
import { makeDevtools } from "@zaymonoid/katha/devtools";
import { type KathaDevtools, mountStoreDevtools } from "@zaymonoid/katha/devtools-panel";
import { ensureDevtoolsShell, type KathaDevtoolsShell } from "@zaymonoid/katha/devtools-shell";
import { mountQueryDevtools } from "@zaymonoid/katha/query-devtools";

/** Debugs `appDevtools`: everything in the bottom frame's Store tab. */
const devtoolsForDevtools = makeDevtools();
/** Debugs the bottom frame itself: which tab it shows. */
const devtoolsForDevtoolsPanel = makeDevtools();
/** Debugs the demo app. */
const appDevtools = makeDevtools({ instrumentSelf: devtoolsForDevtools.instrument });

const store = startDemoApp({ instrument: appDevtools.layer, title: "devtoolception" });

// The normal frame, at the bottom, debugging the app.
const appPanel = ensureDevtoolsShell();
appPanel.instrument = devtoolsForDevtoolsPanel.instrument;
mountStoreDevtools({ devtools: appDevtools.handle, store });
mountQueryDevtools({ store });
appPanel.open = true;

const debuggerElement = (props: Partial<KathaDevtools>) =>
  Object.assign(document.createElement("katha-devtools") as KathaDevtools, props);

// A second frame, docked at the top, debugging the bottom one.
// No `data-katha-devtools-shell` attribute, so `mountDevtoolsTab` never finds
// it; its own storage key, so the two frames keep their own prefs.
const devtoolsPanel = document.createElement("katha-devtools-shell") as KathaDevtoolsShell;
devtoolsPanel.setAttribute("storage-key", "@zaymonoid/katha/devtoolception-shell");
devtoolsPanel.setAttribute("position", "top");
devtoolsPanel.setAttribute("button-position", "top-right");
devtoolsPanel.setAttribute("open", "");
document.body.append(devtoolsPanel);
devtoolsPanel.mount({
  id: "devtools-for-devtools",
  title: "Devtools for devtools",
  order: 0,
  element: debuggerElement({ devtools: devtoolsForDevtools.handle, store: appDevtools.handle }),
});
devtoolsPanel.mount({
  id: "devtools-for-devtools-panel",
  title: "Devtools for devtools panel",
  order: 1,
  element: debuggerElement({ devtools: devtoolsForDevtoolsPanel.handle }),
});
