# katha devtools demo

The shared demo app ([`../demo-app`](../demo-app)): a todo list, a fruit search
and a favourites list, its store instrumented by `makeDebugger()`, with two devtools sharing one shell
(`@zaymonoid/katha/devtools-shell`), each mounted with `mountDevtool`: the
debugger (`makeDebugger()`) and the query inspector (`makeQueryInspector({ store })`). One trigger
(bottom-right) opens it; Alt+Shift+D toggles it; drag its edge to resize, ⤒/⤓
to dock it at the top or bottom. Open `?tools=query` or `?tools=debugger` to load
only one: the shell then has a single tab.

![Both tools in the shared shell](../../docs/devtools-shell-both.png)

The search and favourites use `katha/query`: the search is a query
keyed by its text (every text is fetched once and cached), favourites are a
second query changed by an optimistic mutation.

```sh
cd examples/devtools
deno task serve   # type-checks, bundles app.ts → dist/, serves this folder
deno task build   # just the bundle
```

Then open http://localhost:8000 (`deno task serve --port 8123` for another
port). Things to try:

- type in the search, then retype an earlier text: a cache hit, no fetch. Type
  "!" for a failed entry and Retry it (an invalidation);
- star a fruit: the star flips at once (`mutation/started` puts an overlay),
  then `mutation/success` soft-invalidates favourites and the reconciler
  refetches. Star a berry to see the rollback;
- jump back to a loading or failed step: the store shows it, but nothing
  refetches. A fetch landing while you travel is recorded and shown when you
  go live. A star clicked while travelling is held until you go live;
- open the Query inspector tab: every search text is an entry under
  `fruitSearch`, favourites under `favourites`. Select one to see its data;
  Invalidate refetches it, and the debugger logs the `katha/query/…` actions;
- add a todo (a three-deep saga chain: added → saved → notice → cleared),
  select a step and open the Trace tab, play history back with ▶, ←/→ to
  step, Esc to go live, export and re-import the session.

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
