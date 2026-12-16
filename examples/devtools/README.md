# katha devtools demo

A todo list and a fruit search wired through `makeDevtools().instrument(...)`,
with the `<katha-devtools>` panel docked at the bottom.

```sh
deno task serve:devtools   # bundles app.ts → dist/ and serves examples/devtools
```

Then open http://localhost:8000. Things to try: type fast in the search (watch
`takeLatest` interrupt runs on the process timeline), add a todo (a three-deep
saga chain: added → saved → notice → cleared), select a step and open the
Trace tab, skip a `todos/added`, play history back with ▶, ←/→ to step, Esc
to go live, export and re-import the session.

Set `devtoolsEnabled` in the Boot section of `app.ts` to `false` to run the
same app without devtools: they are created and attached only when enabled,
and the panel is loaded as a separate chunk only then.
