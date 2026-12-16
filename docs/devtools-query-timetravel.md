# Time travel × katha/query

What happens to the query cache, the reconciler and mutations when the store debugger travels, skips,
commits and imports, and what should happen. Every behaviour below is pinned by a test in
[`tests/devtools_query_test.ts`](../tests/devtools_query_test.ts). Tests named `currently: …` pin
behaviour we believe is wrong.

The test app has a `nav.userId` slice, a single-key `user` query derived from it, and a `rename`
mutation with an optimistic overlay. A fake server answers fetches and writes only when the test says
so, so every interleaving is deterministic.

## How the pieces meet

- The **cache is store state** (`queries` slice). It is time travelled like everything else, so the UI
  (`useSelector` / `fromStore` over `query.select`) always renders the cursor's entry.
- **Which queries are wanted** is `derive(state)`, evaluated by the reconciler on every change of
  `ctx.state`. It is also state.
- **Process-local memory is not state**: the reconciler's `inflight` map (key → fetch fiber), running
  mutation handlers, and the open intents they will eventually settle.
- **The registry** (`query-registry.ts`) holds each query's `currentKey` and the overlay functions
  mutations contribute. It is code, registered at definition time, and does not change with the UI.
- **Processes are held while travelling** (`instrument.ts`): the reconciler and mutation listeners see
  neither the override nor actions put during travel. Those actions are released on going live, each
  with the state its fold produced.

Two premises in the brief don't match the code. There is no `useQuery` / `fromQuery` (the UI reads
`query.select` through `useSelector` / `fromStore`). There is also no time-based staleness
(`staleTime`); staleness is only the `isStale` flag, set by invalidation. So nothing registers or
deregisters queries on mount. Cases 4 and 5 are answered with that in mind.

## 1. Jumping to before-load, loading and error states

**Observed.** The store shows the past entry exactly: absent before `started`, `loading` +
`isFetching` at `started`, the error at `query/error`. A subscribed UI sees each in turn. Nothing
refetches, retries or is interrupted, either while travelling or on going live. Before the hold, the
reconciler would have fetched for the absent entry (research §3.1).
Tests: `1: jumping to before-load, …`, `1: a subscribed UI sees each past entry …`.

**Right?** Yes. A past state is a view; the reconciler must not act on it.

## 2. In-flight fetches when you jump

**Observed.** Jumping doesn't cancel an in-flight fetch. Its `query/success` lands while travelling:
the store's reducer holds the cursor, so the UI is unchanged. The debugger folds it onto live history,
and the reconciler doesn't see it. On going live, the store shows the data and the held success is
released to processes with the state it produced, so the reconciler sees a fresh entry and doesn't
refetch. A mutation's `success` landing while travelling likewise soft-invalidates on live history,
and the refetch runs only on going live. Tests: `2: a fetch landing while travelling …`,
`3: a mutation's result landing while travelling …`.

**Right?** Yes. Going live shows what would have happened.

## 3. Invalidation and mutations triggered while travelling

The UI keeps running while you travel, so its puts reach the store.

**Observed.**

- An **invalidation** is recorded, folded onto live history and held. The store still shows the
  cursor. On going live the reconciler sees the entry gone and refetches. Test:
  `3: an invalidation put while travelling refetches only on going live`.
- A **mutation** (`katha/mutation/run`) is also held. The click shows nothing: no write goes out, no
  optimistic overlay appears and the status stays `idle`. On going live the run is released, the write
  goes out, the overlay appears, and success then refetches. Test:
  `currently: a mutation triggered while travelling does nothing visible, then runs on going live`.

**Right?** Holding is right for invalidations: they are cheap and idempotent, and they do what the user
asked once live. For mutations it is wrong. The click looks swallowed, and a real side effect fires
later, out of the context the user clicked in.

**Recommend.** Treat the app as frozen while travelling, as Elm does. The panel should show "N actions
held", and going live should offer _release_ or _discard_. A cheaper step is to make the app's own
inputs visibly inert, e.g. a travelling overlay over the app the panel can draw.

## 4. Staleness and timestamps

**Observed.** `dataUpdatedAt` and `submittedAt` are taken with `Date.now()` in the _process_ and
carried in the action. The reducer never reads the clock. So:

- A response that lands while travelling and is released later keeps the time it actually landed.
  Test: `4: dataUpdatedAt is the time the response landed …`.
- Refolding (skip, import) reproduces the same timestamps.
- A past entry is never stale because of its age. Staleness is the `isStale` flag alone. Test:
  `4: a past entry is never stale by age …`.

**Right?** Yes. Keeping time out of the reducer is what makes replay exact. Keep it that way: if
`staleTime` is ever added, decide staleness in the reconciler against `Date.now()`, never in the
reducer or the selectors.

The one clock leak is `query-devtools.ts`. Its "updated N ago" is `Date.now() - dataUpdatedAt`, so a
past state looks older than it was. **Recommend.** Measure against the viewed step's `at` while
travelling. It's cosmetic.

## 5. Which queries are wanted

**Observed.** "Wanted" is `derive(state)`, so it travels with the state. Jumping to a step where the
query derives a different key with no entry shows the entry as absent (the UI would show a spinner).
That key isn't fetched, either while travelling (held) or on going live (live state derives the live
key). Test: `5: a past state deriving another key …`.

The registry is not time travelled, but it holds code, not data. A past state with a pending intent
renders its overlay through today's registered overlay function: the cache at that step holds `Ada`,
and the UI shows the optimistic `Bob`. Test: `5: a past state with a pending intent renders its overlay
…`.

**Right?** Yes. The only way this goes wrong is hot reload re-registering a _different_ overlay for the
same mutation name: past states would then render with the new function. That's acceptable for a
debugger; just document it.

## 6. Skipping, committing and importing

These are where it goes wrong. All three build a state the reconciler's process-local memory never
saw, and the reconciler trusts the state.

**Observed.**

- **Skipping a `query/success`** leaves the entry `loading` with `isFetching: true` forever. The
  reconciler counts any existing non-stale entry as fresh, and doesn't know that no fiber is behind
  it. Test: `currently: skipping a query/success leaves the entry loading forever …`.
- **Skipping a `query/started`** has the opposite effect. The success now lands on an absent entry, so
  `classifyResponse` takes it for a response that predates a hard invalidate, writes it as stale, and
  the reconciler refetches: a real request caused by a debugger operation. Test:
  `6: skipping a query/started …`.
- **Committing at a loading step** strands the entry the same way. Test:
  `currently: committing at a loading step …`.
- **Importing** a settled session fetches nothing; that's correct. Test:
  `6: importing a settled session fetches nothing`. Importing a session exported **mid-fetch** strands
  the loading entry. Test: `currently: importing a session exported mid-fetch …`.
- **Importing a pending mutation** strands its intent. The overlay shows forever, the status stays
  `pending`, and every refetch of the entry is discarded as untrusted, so the cache can never update.
  Test: `currently: importing a session with a pending mutation …`.

Also (from reading, not tested): after an import, fetches and mutations still running from the
_previous_ session land on the imported state. A `mutation/success` for an unknown `intentId` leaves
lifecycle alone but still applies its invalidations.

**Right?** Stuck entries are wrong. The debugger can produce states the app can't reach on its own
("fetching" with nothing fetching, an intent no handler will settle). The refetch after skipping
`started` is defensible: the app reacting to the state you made is the Redux DevTools model.

**Recommend.**

1. **Reconciler: refetch orphaned entries.** An entry that says `isFetching` while this process has
   no fiber for its key needs a fetch:

   ```ts
   const existingFiber = currentInflight.get(key);
   const orphaned = cached?.isFetching === true && existingFiber === undefined;
   const fresh = cached !== undefined && !cached.isStale && !orphaned;
   ```

   I tried this. The whole suite passes, and exactly the stuck-loading `currently:` tests flip. It also
   covers state restored from storage or SSR. It is _not_ applied, because of the `select` lag below:
   with a lagging `ctx.select`, the reconciler could see the `isFetching` state after the fetch fiber
   has already left `inflight`, and fetch twice. Land the lag fix first.
2. **A restore hook for what the session can't carry.** Pending intents need the mutation handler that
   is gone, which no reconciler rule can supply. The query module should export a pure
   `makeRestoredQueries(state: QueriesState): QueriesState`. It would turn `isFetching` entries into
   `isStale` ones, drop pending intents with their targets marked stale, and turn pending runs into
   errors ("interrupted"). `instrument` would apply it (as a `restore?: (s: S) => S` option) to
   imported and committed states. This is the general answer to research §3.8 for any module with
   process-local memory.

## 7. Export / import serialisability

**Observed.** A session containing a cache, overlays and mutation runs survives
`JSON.parse(JSON.stringify(…))`, and importing it rebuilds the same state. Every query and mutation
action is plain data (fetch effects live in `derive`, never in actions; `intentId` is a string), and
the reducer is pure. The only loss is `undefined` fields (`error: undefined`, `data: undefined`),
which JSON drops; every reader treats a missing field and `undefined` alike. Test:
`7: a session with a query cache and mutations survives a JSON round trip`.

**Right?** Yes, as long as query results and mutation variables are JSON. Document that, and point
Effect-typed data (`Option`, `DateTime`, …) at the Schema codec from research §2.6.

## Other findings

- **`ctx.select` lags the store under the debugger.** Processes get `select = SubscriptionRef.get(
  processState)`, and `processState` advances only when the recorder fiber forwards a transition. So
  a process that puts and then reads doesn't see its own write, while it would without the debugger.
  The reconciler relies on read-your-writes ("`started` is put here, so every state this reconciler
  sees afterwards already has the loading entry"). A 30-interleaving sweep didn't produce a double
  fetch, but the invariant isn't guaranteed. **Recommend**, in `instrument.ts`: while live, `select`
  reads the store (`ctx.select()`); while travelling it reads the held state. Rule: _instrumentation
  must not weaken a process's read-your-writes_.
- **Reconciler puts carry no cause.** The refetch after a `mutation/success` is unlinked in the
  panel, because the reconciler reacts to a state change, not under a trigger. Running `reconcile`
  under the triggering transition's action (it could subscribe to `ctx.transitions` instead of
  `ctx.state`) would link `invalidate → started → success` chains.

## Ranked recommendations

1. **Make `processCtx.select` read-your-writes while live** (`instrument.ts`, a few lines). It is the
   precondition for 2, and keeps the debugger from changing how processes behave.
2. **Refetch orphaned `isFetching` entries in the reconciler** (`query.ts`, one line, tried and
   green). It fixes stuck loading after skip, commit, import and restore.
3. **Add a restore hook plus `makeRestoredQueries`** for imported and committed states. It fixes
   stranded intents and pending mutations, which (2) can't.
4. **Freeze or flag app input while travelling.** Show held actions and offer release or discard on
   going live, so mutations don't fire later, out of context.
5. **Give reconciler puts a cause**, for the panel's chains.
6. **Measure "updated N ago" against the viewed step** in `query-devtools.ts`, and document that
   staleness must stay out of the reducer if `staleTime` arrives.
7. **Document serialisability**: query data and mutation variables must be JSON, or go through the
   Schema codec.
