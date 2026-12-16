# Changelog

All notable changes to katha are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and katha follows
[Semantic Versioning](https://semver.org/) (pre-1.0, so minor versions may break).

## [Unreleased]

### Changed

- `<query-devtools>` styles itself: it renders into a shadow root with its own CSS instead of
  Tailwind classes in the light DOM, so it no longer needs the host page to load Tailwind (or scan
  katha's sources). It looks the same. If you styled or queried its internals from outside, use the
  new `trigger` / `panel` CSS parts and `el.shadowRoot`. Its trigger and panel now sit at
  `z-index` 2147483001 / 2147483000 (was 50 / 40), above app UI.
- `<query-devtools>` works when bundled: it declares its reactive properties with `static
  properties` instead of decorators, which `deno bundle` / esbuild left in the output as syntax
  browsers can't parse.

### Added

- `<query-devtools>` placement: `button-position` (`bottom-right` by default, `bottom-left`,
  `top-right`, `top-left`) and `position` (the panel's dock, `bottom` by default, or `top`), as
  attributes or properties. A top toggle moves just below an open top-docked panel. The panel height
  is the `--query-devtools-height` custom property (default `40vh`).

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

[0.5.0]: https://github.com/zaymonoid/katha/compare/v0.4.0...v0.5.0
