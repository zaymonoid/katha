# katha demo app

The app the examples share: an inbox, built on `katha/query` queries and
optimistic mutations, with an undoable archive. It knows nothing of devtools.

```ts
import { startDemoApp } from "@katha-examples/demo-app";

const store = startDemoApp({ instrument: appDebugger?.layer, title: "devtools demo" });
```

`startDemoApp` builds the store, under `instrument` if given (any layer
providing `StoreInstrument`, e.g. `makeDebugger().layer`), defines
`<demo-app>`, and returns the store's handle for the caller's tools. The page
only needs a `<demo-app>` element.

It is laid out as the docs' "Structuring an app" guide:

```text
mod.ts                 startDemoApp: provides the fake server, starts the store
store/
  state.ts             the combined reducer, AppState and AppAction
  combinators.ts       takeEvery and the others, with the app's types
  store.ts             the root process, the store's layer and the store ref
features/inbox/
  inbox.ts             the slice: open message, archives awaiting Undo, last failure
  api.ts               MailApi, the server as a service, and a fake one
  seed.ts              the fake server's mail
  queries.ts           inbox/list, inbox/body and the selectors they share
  mutations.ts         inbox/setStarred, inbox/markRead, inbox/archiveMessages
  process.ts           mark read after a second; send archives after four
  select.ts            selectInboxView: everything the view renders, as data
  inbox-view.ts        <demo-app>
  inbox_test.ts        the slice, the selectors and the processes
```

`inbox_test.ts` tests the slice and the selectors as pure functions, and the
processes against a fake `MailApi` on a test clock. Run it with `deno task test`
here; the root `deno task test` runs it too.

It is a [Deno workspace](https://docs.deno.com/runtime/fundamentals/workspaces/)
member with a `name` (so the examples import it by name) but no `version`, so
it is never published.
