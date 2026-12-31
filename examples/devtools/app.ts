/**
 * katha devtools demo — the shared demo app, debugged by the debugger and
 * inspected by the query inspector, two devtools in katha's shell.
 */

import { startDemoApp } from "@katha-examples/demo-app";

// Devtools are optional twice over: made only when enabled, and attached only
// by providing their layer. Imported dynamically so a build without them
// doesn't bundle them.
const devtoolsEnabled = true;
const appDebugger = devtoolsEnabled
  ? (await import("@zaymonoid/katha/debugger")).makeDebugger()
  : undefined;

const store = startDemoApp({ instrument: appDebugger?.layer, title: "devtools demo" });

if (appDebugger) {
  // Each devtool is a tab of the one shell. `?tools=debugger` or
  // `?tools=query` mounts just one. A tab's view loads when it first opens.
  const tools = new URLSearchParams(location.search).get("tools")?.split(",") ?? [
    "debugger",
    "query",
  ];
  const [{ mountDevtool }, { makeQueryInspector }] = await Promise.all([
    import("@zaymonoid/katha/devtools-shell"),
    import("@zaymonoid/katha/query-inspector"),
  ]);
  if (tools.includes("debugger")) mountDevtool(appDebugger);
  if (tools.includes("query")) mountDevtool(makeQueryInspector({ store }));
}
