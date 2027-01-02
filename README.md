# katha

> **katha** (कथा) /kə.tʰɑː/ _n. Sanskrit_ — a story; a narrative told in sequence, where each event arises from the last and shapes what follows.

Saga-pattern state management built on [Effect-TS](https://effect.website) structured concurrency — a minimal store plus long-running processes that coordinate side effects with typed cancellation, scoped lifetimes, and fiber-based coordination.

**[Documentation](https://katha.zaymonoid.com/docs)** · [Quick start](https://katha.zaymonoid.com/docs/quick-start) · [Tutorial](https://katha.zaymonoid.com/docs/tutorial)

> ⚠️ **Pre-1.0 experimental release.** The API is unstable and may change between versions. Expect breaking changes without notice.

## In the Beginning

As Effect grows in popularity, developers need a way to manage application state that leverages the runtime they're already using — without being locked to a specific UI library.

Redux-saga showed that long-running processes coordinating side effects via actions is a powerful model. katha brings that model to Effect-TS, where the runtime already provides everything sagas need.

katha connects a minimal store (reducer + action stream) with the familiar saga combinators (`takeEvery`, `takeLatest`, `takeLeading`, `debounce`). Because processes are plain Effects, all the async machinery — retries, timeouts, scheduling, resource management, dependency injection — comes from the Effect ecosystem natively. No reinventing the wheel.

**katha unbraids view, state and process:**

- **Components** react to changing state and dispatch actions. That's all they need to care about.
- **Reducers** decide the next state.
- **Processes** orchestrate what happens over time: the timers, the waiting, the cancelling.

See it running in the [quick start](https://katha.zaymonoid.com/docs/quick-start): Conway's Game of Life, which you can pause, step, draw on and speed up while it runs.

**Leverage the power of Effect for state, and let UI libraries do the thing they're actually good at.** Bridge katha natively into your reactive UI library of choice — [React via hooks](https://katha.zaymonoid.com/docs/ui/react), [Lit via reactive controllers](https://katha.zaymonoid.com/docs/ui/lit), or [write your own](https://katha.zaymonoid.com/docs/ui/write-your-own). **Effect types never leak to the UI**: components read plain values and call `dispatch`.

- [katha and React](https://katha.zaymonoid.com/docs/ui/react)
- [katha and Lit](https://katha.zaymonoid.com/docs/ui/lit)

## Install

```bash
# npm
npm install @zaymonoid/katha effect@^4

# deno
deno add jsr:@zaymonoid/katha npm:effect@^4
```

katha is compatible with [Effect 4](https://github.com/Effect-TS/effect).

## What's in the box

- **[Combinators](https://katha.zaymonoid.com/docs/concepts/combinators)** — saga-style concurrency strategies for handling actions. Run them all, keep the latest, ignore the rest, or wait for quiet.
- **[katha/query](https://katha.zaymonoid.com/docs/query)** — data fetching with caching and stale-while-revalidate. The query system is itself just a reducer + process — the same primitives available to user-land code.
- **[Optimistic updates](https://katha.zaymonoid.com/docs/query/optimistic-updates)** — rollback is a non-event. No snapshots, no compensating actions.
- **[Services](https://katha.zaymonoid.com/docs/guides/services)** — provide a dependency once, where you build the store. Leaving it out is a type error, not a runtime surprise.
- **[Testing](https://katha.zaymonoid.com/docs/guides/testing)** — testing against a fake is the same wiring with a different layer.
- **[Devtools](https://katha.zaymonoid.com/docs/devtools)** — time travel, state diffs, and which action caused which. [Try them on a running app](https://katha.zaymonoid.com/examples/devtools).

## License

MIT
