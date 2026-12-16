# katha devtools demo

A todo list, a fruit search and a favourites list wired through
`makeDevtools().instrument(...)`, with the `<katha-devtools>` panel docked at
the bottom. The search and favourites use `katha/query`: the search is a query
keyed by its text (every text is fetched once and cached), favourites are a
second query changed by an optimistic mutation.

```sh
deno task serve:devtools   # bundles app.ts → dist/ and serves examples/devtools
```

Then open http://localhost:8000. Things to try:

- type in the search, then retype an earlier text: a cache hit, no fetch. Type
  "!" for a failed entry and Retry it (an invalidation);
- star a fruit: the star flips at once (`mutation/started` puts an overlay),
  then `mutation/success` soft-invalidates favourites and the reconciler
  refetches. Star a berry to see the rollback;
- jump back to a loading or failed step: the store shows it, but nothing
  refetches. A fetch landing while you travel is recorded and shown when you
  go live. A star clicked while travelling is held until you go live;
- add a todo (a three-deep saga chain: added → saved → notice → cleared),
  select a step and open the Trace tab, skip a `todos/added`, play history
  back with ▶, ←/→ to step, Esc to go live, export and re-import the session.

See `docs/devtools-query-timetravel.md` for what time travel does to the query
cache.

Set `devtoolsEnabled` in the Boot section of `app.ts` to `false` to run the
same app without devtools: they are created and attached only when enabled,
and the panel is loaded as a separate chunk only then.
