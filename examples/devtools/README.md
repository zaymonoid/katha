# katha devtools demo

The shared demo app ([`../demo-app`](../demo-app)), an inbox, its store
instrumented by `makeDebugger()`, with two devtools sharing one shell
(`@zaymonoid/katha/devtools-shell`), each mounted with `mountDevtool`: the
debugger (`makeDebugger()`) and the query inspector
(`makeQueryInspector({ store })`). One trigger
(bottom-right) opens it; Alt+Shift+D toggles it; drag its edge to resize, ⤒/⤓
to dock it at the top or bottom.

![Both tools in the shared shell](../../docs/devtools-shell-both.png)

```sh
cd examples/devtools
deno task serve   # type-checks, bundles app.ts → dist/, serves this folder
deno task build   # just the bundle
```

Then open http://localhost:8000 (`deno task serve --port 8123` for another
port). Things to try:

- open a message, then another, then the first again: its body is cached by
  id (`inbox/body`), so no fetch. Mia's report times out the first time: Retry
  it (an invalidation);
- star a message: the star flips at once (`mutation/started` puts an
  overlay), then `mutation/success` soft-invalidates `inbox/list` and it
  refetches;
- flick through unread messages: only the one you stay on for a second is
  marked read (`takeLatest` interrupts the others);
- archive a message, then Undo within four seconds; or let it go and follow
  the chain in the debugger: `inbox/archive` → (debounce) → the
  `inbox/archiveMessages` mutation → the `inbox/list` refetch. Select a step
  and open the Trace tab;
- jump back to a loading or failed step: the store shows it, but nothing
  refetches. A fetch landing while you travel is recorded and shown when you
  go live. A star clicked while travelling is held until you go live;
- open the Query inspector tab: `inbox/list`, and each message opened under
  `inbox/body`. Invalidate one to refetch it;
- play history back with ▶, ←/→ to step, Esc to go live, export and re-import
  the session.

See `docs/devtools-query-timetravel.md` for what time travel does to the query
cache.

## How it's wired

This folder is a [Deno workspace](https://docs.deno.com/runtime/fundamentals/workspaces/)
member of the repo root (`"workspace"` in `../../deno.json`). It imports katha
exactly as an app would — `@zaymonoid/katha`, `@zaymonoid/katha/query`,
`@zaymonoid/katha/debugger`, … — and the workspace resolves those names
through the root's `exports` to the local `src/`, so edits show up on the next
build without publishing. A path the package doesn't export fails here as it
would for a user. Its own `deno.json` holds its tasks and dependencies; being a
member without a `name`, it is never published (JSR) and the npm build
(`scripts/build_npm.ts`) never sees it.

The app itself (store, reducers, processes, queries, view) lives in the
`@katha-examples/demo-app` member, imported by name; `app.ts` is just the
devtools wiring, handing the app its store layer and mounting the tools.

Set `devtoolsEnabled` in `app.ts` to `false` to run the
same app without devtools: they are created and attached only when enabled,
and both tools (and the shell they share) are separate chunks, loaded only then.
