# katha devtools demo

A todo list, a fruit search and a favourites list wired through
`makeDevtools().instrument(...)`, with two panels: the store debugger
`<katha-devtools>` (toggle bottom-right, docked at the bottom) and the query
cache `<query-devtools>` (toggle top-left, docked at the top). Each owns an
edge, so both can be open at once.

![Both panels open](../../docs/devtools-panels-both.png)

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
- open the query cache (top-left toggle): every search text is an entry under
  `fruitSearch`, favourites under `favourites`. Select one to see its data;
  Invalidate refetches it, and the debugger logs the `katha/query/…` actions;
- add a todo (a three-deep saga chain: added → saved → notice → cleared),
  select a step and open the Trace tab, skip a `todos/added`, play history
  back with ▶, ←/→ to step, Esc to go live, export and re-import the session.

See `docs/devtools-query-timetravel.md` for what time travel does to the query
cache.

## How it's wired

This folder is a [Deno workspace](https://docs.deno.com/runtime/fundamentals/workspaces/)
member of the repo root (`"workspace"` in `../../deno.json`). It imports katha
exactly as an app would — `@zaymonoid/katha`, `@zaymonoid/katha/query`,
`@zaymonoid/katha/devtools`, … — and the workspace resolves those names
through the root's `exports` to the local `src/`, so edits show up on the next
build without publishing. A path the package doesn't export fails here as it
would for a user. Its own `deno.json` holds its tasks and dependencies; being a
member without a `name`, it is never published (JSR) and the npm build
(`scripts/build_npm.ts`) never sees it.

Set `devtoolsEnabled` in the Boot section of `app.ts` to `false` to run the
same app without devtools: they are created and attached only when enabled,
and both panels are separate chunks, loaded only then.
