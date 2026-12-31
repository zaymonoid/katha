# katha devtoolception

The debugger, debugged by itself. The shared demo app
([`../demo-app`](../demo-app)) runs under a debugger as usual — the
bottom shell, with its Debugger and Query inspector tabs. A second shell docked at the
top debugs that one:

- **Devtools for devtools** debugs the Debugger tab (its log, cursor, playback,
  selection, filters): `makeDevtools({ instrumentSelf: devtoolsForDevtools.instrument })`;
- **Devtools for devtools shell** debugs the shell, whose one piece of state is
  the tab it shows: `ensureDevtoolsShell().instrument`.

![Devtoolception: the debugger's debuggers at the top, the app's at the bottom](../../docs/devtoolception.png)

```sh
cd examples/devtoolception
deno task serve   # type-checks, bundles app.ts → dist/, serves this folder
deno task build   # just the bundle
```

Then open http://localhost:8000. Things to try:

- use the app, then select an earlier step in the top Devtools for devtools
  tab: the bottom Debugger tab rewinds (fewer steps, an older cursor) while the
  app stays put. Esc or Live there, and it catches up;
- play the top shell (▶): the bottom Debugger log rebuilds step by step;
- play the bottom shell: the top log records `devtools/playStarted`,
  `playStepped`… `playStopped`;
- switch the bottom shell between Debugger and Queries, then scrub the top
  Devtools for devtools shell tab: the bottom shell switches back and forth.

While the top shell travels, `appDevtools`' processes are held like any
app's: its playback keeps running on the live view, its steps recorded but
not shown, so going live lands where playback got to.

The top shell is a `<katha-devtools-shell>` of its own, without the
`data-katha-devtools-shell` attribute (so `mountDevtoolsTab` keeps using the
bottom one) and with its own `storage-key` (so each shell keeps its own open
state, tab, height and edge). Alt+Shift+D toggles both.
