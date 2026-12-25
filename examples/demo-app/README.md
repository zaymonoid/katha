# katha demo app

The app the examples share: a todo list, a fruit search (a `katha/query` query)
and a favourites list (an optimistic mutation). It knows nothing of devtools.

```ts
import { startDemoApp } from "@katha-examples/demo-app";

const store = startDemoApp({ instrument: devtools?.layer, title: "devtools demo" });
```

`startDemoApp` builds the store, under `instrument` if given (any layer
providing `StoreInstrument`, e.g. `makeDevtools().layer`), defines
`<demo-app>` and adopts its styles into the page, and returns the store's
handle for the caller's tools. The page only needs a `<demo-app>` element.

It is a [Deno workspace](https://docs.deno.com/runtime/fundamentals/workspaces/)
member with a `name` (so the examples import it by name) but no `version`, so
it is never published; it has no tasks of its own.
