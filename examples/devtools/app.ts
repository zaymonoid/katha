/**
 * katha devtools demo — the shared demo app, instrumented with `makeDevtools`
 * and inspected with the debugger and the query inspector, two tabs of
 * katha's shared devtools shell.
 */

import { startDemoApp } from "@katha-examples/demo-app";

// Devtools are optional twice over: made only when enabled, and attached only
// by providing their layer. Imported dynamically so a build without them
// doesn't bundle them.
const devtoolsEnabled = true;
const devtools = devtoolsEnabled
  ? (await import("@zaymonoid/katha/devtools")).makeDevtools()
  : undefined;

const store = startDemoApp({ instrument: devtools?.layer, title: "devtools demo" });

if (devtools) {
  // Each tool mounts a tab into the one shared devtools shell; whichever
  // loads first creates it, and either works alone: `?tools=debugger` or
  // `?tools=query` mounts just one. Each is a chunk of its own, loaded only
  // when enabled.
  const tools = new URLSearchParams(location.search).get("tools")?.split(",") ?? [
    "debugger",
    "query",
  ];
  await Promise.all([
    tools.includes("debugger") &&
      import("@zaymonoid/katha/debugger").then(({ mountDebugger }) =>
        mountDebugger({ devtools: devtools.handle, store }),
      ),
    tools.includes("query") &&
      import("@zaymonoid/katha/query-inspector").then(({ mountQueryInspector }) =>
        mountQueryInspector({ store }),
      ),
  ]);
}
