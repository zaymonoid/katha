# katha

Saga-pattern state management built on Effect-TS structured concurrency.

## Tech

- Deno runtime, TypeScript
- Functional TypeScript: pure functions tested, effects at edges, data over classes
- Commands: `deno task test` (all tests, plus `check:graph`: core entries must not reach devtools), `deno task check` (Biome lint/format)
- Tests: `tests/` mirrors `src/`, with the devtools' tests in `tests/devtools/`. An example keeps its own tests beside its code (`examples/demo-app/features/inbox/inbox_test.ts`); the root `test` task runs them too
- Devtools stay out of core: `src/devtools*`, `src/debugger.ts` and `src/query-inspector.ts` import core, never the reverse. Hooks core offers tooling live in `src/trace.ts` and `StoreInstrument` (`src/makeStore.ts`)
- Examples are Deno workspace members (`examples/*`, listed in root `deno.json` `workspace`): they import `@zaymonoid/katha/...` like a user and run their own tasks from their folder (`cd examples/devtools && deno task serve`). The demo app they share is the `examples/demo-app` member, imported as `@katha-examples/demo-app` (`startDemoApp({ instrument })`); each example is just its devtools wiring
- **Every code change must pass `deno task test` and `deno task check` before being considered complete.**
- Devtools naming: the **shell** (`<katha-devtools-shell>`, `src/devtools-shell.ts`) hosts the devtools, each a tab; a **devtool** is plain data (`Devtool`, `src/devtools/devtool.ts`) that `mountDevtool` mounts, its view made by `load` when the tab first opens. Two so far: the **debugger**, for a whole katha instance (`makeDebugger`, `@zaymonoid/katha/debugger`, view `<katha-debugger>`), and the **query inspector**, for the query cache (`makeQueryInspector`, `@zaymonoid/katha/query-inspector`, view `<katha-query-inspector>`). Don't call any of them "frame" or "panel". The debugger entry stays free of Lit: its view is a dynamic import
