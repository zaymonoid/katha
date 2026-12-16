# katha devtools demo

A todo list and a fruit search wired through `makeDevtools().instrument(...)`,
with the `<katha-devtools>` panel docked at the bottom.

```sh
deno task serve:devtools   # bundles app.ts → app.js and serves examples/devtools
```

Then open http://localhost:8000. Things to try: type fast in the search (watch
`takeLatest` interrupt runs on the process timeline), add a todo (a three-deep
saga chain: added → saved → notice → cleared), select a step and open the
Trace tab, skip a `todos/added`, play history back with ▶, ←/→ to step, Esc
to go live, export and re-import the session.
