# katha

Saga-pattern state management built on Effect-TS structured concurrency.

## Tech

- Deno runtime, TypeScript
- Functional TypeScript: pure functions tested, effects at edges, data over classes
- Commands: `deno task test` (all tests, plus `check:graph`: core entries must not reach devtools), `deno task check` (Biome lint/format)
- Devtools stay out of core: `src/devtools*`, `src/debugger.ts` and `src/query-devtools.ts` import core, never the reverse. Hooks core offers tooling live in `src/trace.ts` and `StoreInstrument` (`src/makeStore.ts`)
- Examples are Deno workspace members (`examples/*`, listed in root `deno.json` `workspace`): they import `@zaymonoid/katha/...` like a user and run their own tasks from their folder (`cd examples/devtools && deno task serve`). The demo app they share is the `examples/demo-app` member, imported as `@katha-examples/demo-app` (`startDemoApp({ instrument })`); each example is just its devtools wiring
- **Every code change must pass `deno task test` and `deno task check` before being considered complete.**
- Devtools naming: the **shell** is the shared container (`<katha-devtools-shell>`, `src/devtools-shell.ts`) that tools mount tabs into; the **debugger** is the katha instance debugger tab (`<katha-debugger>`, `@zaymonoid/katha/debugger`); `makeDevtools` (`@zaymonoid/katha/devtools`) is the model both read. Don't call either "frame" or "panel"
