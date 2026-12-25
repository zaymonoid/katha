# katha devtoolception

The store debugger, debugged by itself. The shared demo app
([`../demo-app`](../demo-app)) runs under a store debugger as usual — the
bottom frame, with its Store and Queries tabs — and two more debuggers debug
that one, in a second frame docked at the top:

- **Devtools** records the debugger's own store (its log, cursor and
  playback): `makeDevtools({ instrumentSelf: outer.instrument })`;
- **Devtools panel** records the Store tab's UI store (selection, filter,
  open tab): the panel's `instrument` property.

The app feeds the inner debugger; the inner feeds the outer ones.

![Devtoolception: the outer frame at the top, the normal one at the bottom](../../docs/devtoolception.png)

```sh
cd examples/devtoolception
deno task serve   # type-checks, bundles app.ts → dist/, serves this folder
deno task build   # just the bundle
```

Then open http://localhost:8000. Things to try:

- use the app, then select an earlier step in the top Devtools tab: the
  bottom Store tab rewinds (fewer steps, an older cursor) while the app stays
  put. Esc or Live there, and it catches up;
- play the top frame (▶): the bottom Store log rebuilds step by step;
- play the bottom frame: the top log records `devtools/playStarted`,
  `playStepped`… `playStopped`;
- click around the bottom Store tab and watch the Devtools panel tab record
  its UI actions.

While the top frame travels, the inner debugger's processes are held like any
app's: its playback keeps running on the live view, its steps recorded but
not shown, so going live lands where playback got to.

The top frame is a `<katha-devtools-shell>` of its own, without the
`data-katha-devtools-shell` attribute (so `mountDevtoolsTab` keeps using the
bottom one) and with its own `storage-key` (so each frame keeps its own open
state, tab, height and edge). Alt+Shift+D toggles both.
