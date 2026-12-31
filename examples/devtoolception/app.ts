/**
 * katha devtoolception — the store debugger, debugged by itself.
 *
 * The shared demo app runs under a store debugger as usual: the bottom frame,
 * with the Store and Queries tabs. Two more debuggers debug that one, in a
 * second frame docked at the top:
 * - "Devtools" records the debugger's own store (its log, cursor, playback),
 *   via `makeDevtools({ instrumentSelf })`;
 * - "Devtools panel" records the Store tab's UI store (selection, filter,
 *   tab), via the panel's `instrument` property.
 * The app feeds the inner debugger, the inner feeds the outer ones. Travel the
 * top frame and the bottom Store tab rewinds while the app stays put.
 */

import { startDemoApp } from "@katha-examples/demo-app";
import { makeDevtools } from "@zaymonoid/katha/devtools";
import type { KathaDevtools } from "@zaymonoid/katha/devtools-panel";
import { mountQueryDevtools } from "@zaymonoid/katha/query-devtools";
import "@zaymonoid/katha/devtools-panel";
import {
  ensureDevtoolsShell,
  type KathaDevtoolsShell,
  mountDevtoolsTab,
} from "@zaymonoid/katha/devtools-shell";

const outer = makeDevtools();
const outerPanel = makeDevtools();
const devtools = makeDevtools({ instrumentSelf: outer.instrument });

const store = startDemoApp({ instrument: devtools.layer, title: "devtoolception" });

const panel = (props: Partial<KathaDevtools>) =>
  Object.assign(document.createElement("katha-devtools") as KathaDevtools, props);

// The normal frame, at the bottom, debugging the app. Its Store panel's UI
// store is instrumented for the "Devtools panel" tab.
mountDevtoolsTab({
  id: "katha-store",
  title: "Store",
  order: 0,
  element: panel({ devtools: devtools.handle, store, instrument: outerPanel.instrument }),
});
mountQueryDevtools({ store });
ensureDevtoolsShell().open = true;

// A second frame, docked at the top, for the debuggers debugging the debugger.
// No `data-katha-devtools-shell` attribute, so `mountDevtoolsTab` never finds
// it; its own storage key, so the two frames keep their own prefs.
const top = document.createElement("katha-devtools-shell") as KathaDevtoolsShell;
top.setAttribute("storage-key", "@zaymonoid/katha/devtoolception-shell");
top.setAttribute("position", "top");
top.setAttribute("button-position", "top-right");
top.setAttribute("open", "");
document.body.append(top);
top.mount({
  id: "devtoolception",
  title: "Devtools",
  order: 0,
  element: panel({ devtools: outer.handle, store: devtools.handle }),
});
top.mount({
  id: "devtoolception-panel",
  title: "Devtools panel",
  order: 1,
  element: panel({ devtools: outerPanel.handle }),
});
