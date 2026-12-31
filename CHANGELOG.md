# Changelog

All notable changes to katha are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and katha follows
[Semantic Versioning](https://semver.org/) (pre-1.0, so minor versions may break).

## [Unreleased]

### Added

- Devtoolception: debug the debugger with another one. `makeDevtools({ instrumentSelf })`
  instruments the debugger's own store with another debugger's `instrument` (default: none, as
  before), and `<katha-devtools-shell>` takes an `instrument` property for its own store, which
  holds the tab on screen. `<katha-devtools-shell>` reads an optional `storage-key` attribute, so a second shell keeps its
  own prefs. See the new `examples/devtoolception`, which shares the demo app
  (`examples/demo-app`) with `examples/devtools`.
- `dispatch` on `StoreHandle`, and so on the ref from `createStoreRef`. It is the new name for the
  handle's `put`: same signature, same behaviour.

### Changed

- `dispatch` is a required member of `StoreHandle`, and katha's own code (`useMutation`, the query
  inspector) calls it instead of `put`. If you write a handle by hand, such as a fake in a test, add
  `dispatch` next to `put`, as the same function. One with only `put` no longer type-checks, and
  throws when katha dispatches through it. A handle that spreads a real one and replaces only `put`,
  such as a logging wrapper, still type-checks, but katha's own actions no longer go through it.
  Replace `dispatch` as well.
- **Breaking:** mutation action ids move under `katha/query/`: `katha/mutation/run`, `started`,
  `success` and `error` are now `katha/query/mutation/run`, `started`, `success` and `error`, so
  everything katha/query dispatches shares one prefix. Code using the exported `MutationActionId`
  constants needs no change; code matching the strings, and saved devtools sessions or logs holding
  the old ids, do.

- **Breaking:** the query devtools are the query inspector, one of the devtools the shell hosts
  next to the debugger. `@zaymonoid/katha/query-devtools` is now `@zaymonoid/katha/query-inspector`,
  `<query-devtools>` is `<katha-query-inspector>`, and `QueryDevtools` is `KathaQueryInspector`.
- **Breaking:** the devtools share one shell. `@zaymonoid/katha/devtools-shell` adds
  `<katha-devtools-shell>`, a single trigger button and a docked, resizable set of tabs (Alt+Shift+D;
  open state, tab, height and edge persist), and `mountDevtoolsTab`. `mountQueryInspector({ store })`
  and `mountDebugger({ devtools, store })` mount each tool as a tab, creating the shell if
  needed. `<katha-query-inspector>` and `<katha-debugger>` are now content only: they lost their own
  trigger buttons, `button-position` / `position` / `open` attributes, the
  `--query-devtools-height` property and the `trigger` part, and fill their container.

- `<katha-query-inspector>` styles itself: it renders into a shadow root with its own CSS instead of
  Tailwind classes in the light DOM, so it no longer needs the host page to load Tailwind (or scan
  katha's sources). It looks the same. If you styled or queried its internals from outside, use the
  new `root` CSS part and `el.shadowRoot`.
- `<katha-query-inspector>` works when bundled: it declares its reactive properties with `static
  properties` instead of decorators, which `deno bundle` / esbuild left in the output as syntax
  browsers can't parse.

### Deprecated

- `put` on `StoreHandle`. It still works, as an alias: `put` and `dispatch` are the same function.

To migrate, rename `put` to `dispatch` where you call it on a store ref or a `StoreHandle`. In a
process, keep `yield* ctx.put(…)`: `put` on `StoreContext` and on the `Store` that `makeStore`
returns is an Effect that finishes after the reducer has run, and is not deprecated.

## [0.5.0] - 2026-12-15

### Added

- Queries and mutations can use services from the store's environment
  ([#18](https://github.com/zaymonoid/katha/pull/18)). Whatever a query's `fetch` or a mutation's
  `run` requires becomes a requirement of its `process`, and so of the store, so you provide it once
  where the store is built instead of with `Effect.provide` on each definition. Existing
  `defineQuery<T, S>(…)` call sites compile unchanged; see "Using services" in the README.

### Changed

- Each query fetch and mutation run now runs in its own scope
  ([#18](https://github.com/zaymonoid/katha/pull/18)). A resource acquired in a fetch is released
  when the fetch ends, and interrupting a fetch waits for its finalizers.
- `@zaymonoid/katha/react` needs `use-sync-external-store` installed alongside `react`
  ([#17](https://github.com/zaymonoid/katha/pull/17)). It is an optional peer dependency, so
  Lit-only installs don't pull in React.
- `fromStore`'s `value` is read-only ([#17](https://github.com/zaymonoid/katha/pull/17)).

### Fixed

- React: `useSelector` no longer misses store updates after React abandons a render, such as a
  `startTransition` update that suspends ([#17](https://github.com/zaymonoid/katha/pull/17)).
- Lit: `fromStore` no longer serves stale values when a selector reads host properties, is current
  in `willUpdate`, and no longer runs the selector before host properties are set
  ([#17](https://github.com/zaymonoid/katha/pull/17)).

[Unreleased]: https://github.com/zaymonoid/katha/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/zaymonoid/katha/compare/v0.4.0...v0.5.0
