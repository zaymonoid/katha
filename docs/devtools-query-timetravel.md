# Time travel × katha/query

What happens to the query cache, the reconciler and mutations when the debugger travels, skips,
commits and imports, and what should happen. Every behaviour below is pinned by a test in
[`tests/devtools_query_test.ts`](../tests/devtools_query_test.ts). Tests named `currently: …` pin
behaviour we believe is wrong and haven't fixed.

> **Note:** skipping actions was later removed from the debugger. The cases below that skip a step
> are kept as a record; commit and import still exercise the same recovery paths.

**Status.** Recommendations 1–3 and 5 below are fixed (see [What was fixed](#what-was-fixed)). Sections 1–7
describe what the spike observed; where a fix changed the outcome, the section says so.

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
  with the state its fold produced. Since the fixes, `select` still reads a process's own writes while
  travelling, and reads the store itself while live.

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
- A **mutation** (`katha/query/mutation/run`) is also held. The click shows nothing: no write goes out, no
  optimistic overlay appears and the status stays `idle`. On going live the run is released, the write
  goes out, the overlay appears, and success then refetches. Test:
  `currently: a mutation triggered while travelling does nothing visible, then runs on going live`.

**Right?** Holding is right for invalidations: they are cheap and idempotent, and they do what the user
asked once live. For mutations it is wrong. The click looks swallowed, and a real side effect fires
later, out of the context the user clicked in.

**Recommend.** Treat the app as frozen while travelling, as Elm does. The debugger should show "N actions
held", and going live should offer _release_ or _discard_. A cheaper step is to make the app's own
inputs visibly inert, e.g. a travelling overlay over the app the debugger can draw.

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

The one clock leak is `query-inspector.ts`. Its "updated N ago" is `Date.now() - dataUpdatedAt`, so a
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

**Fixed.** The four stuck cases above now recover. Skipping a `query/success` refetches the entry it
leaves loading (fix 2). A commit at a loading step, an import mid-fetch and an import with a pending
mutation get a `restored` step, after which the reconciler refetches (fix 3). The tests are renamed
`6: …` and assert the recovery.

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
   covers state restored from storage or SSR. The spike didn't apply it, because of the `select` lag below:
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
  must not weaken a process's read-your-writes_. **Fixed** (fix 1).
- **Reconciler puts carry no cause.** The refetch after a `mutation/success` is unlinked in the
  debugger, because the reconciler reacts to a state change, not under a trigger. Running `reconcile`
  under the triggering transition's action (it could subscribe to `ctx.transitions` instead of
  `ctx.state`) would link `invalidate → started → success` chains. **Fixed** (fix 4), without
  changing what drives the reconciler.

## What was fixed

### 1. Read-your-writes under the debugger (`instrument.ts`)

The store's reducer keeps the processes' view, `frozen`. It is `undefined` while live and set while
travelling. Overrides set it in the same reduction as the store's state, because each override now says
whether it starts or ends travel. Processes' `select`:

- **live**: reads the store (`ctx.select()`), so a put is visible to the next read, exactly as without
  the debugger;
- **travelling**: reads the live state as it was when travel began, plus the process's own puts since.
  Processes never read a past state, and never miss their own write. The UI's puts stay held.

The store's hold now uses the same flag instead of the debugger handle's (asynchronously updated)
`cursor`. So the store, `select` and the transitions processes receive all switch at one point in the
reducer. Because of this, a recorded action carries `held: true` when the store held it rather than
reducing it, and the debugger folds it onto live history even if it is recorded after going live.
Before, an action put in the gap between `devtools/live` and the override was recorded with the past
state as its result. `syncStore` also sends an override when only the hold changes: a commit at the
cursor leaves the store's state as it is but must end the hold.

`ctx.state` and `ctx.transitions` still lag `select`, as they may in any store. Tests:
`processes read their own writes while live`, `while travelling, processes read the live state and
their own puts, never the past`, `committing at the cursor ends the hold`, `one action object put while
held and again live is held only once` (`devtools_instrument_test.ts`). The first two fail on the old
`instrument.ts`. The existing "processes are held while travelling and catch up on going live" test
passes unchanged.

### 2. Orphaned fetching entries (`query.ts`, reconciler)

An entry marked `isFetching` with no fiber of this reconciler's behind it counts as stale, so it is
fetched. Fix 1 makes this safe: a fetch puts its outcome before it leaves `inflight`, and `select` now
shows that outcome.

**Without the debugger**, an orphan comes from:

- **An initial or hydrated state taken mid-fetch.** Before, it stayed loading forever. Now it is fetched
  once. That is correct. Test: `process: an initial state claiming a fetch is fetched once`.
- **A fetch that interrupts itself.** It reports nothing, so its entry keeps `isFetching`. A bare
  orphan rule would refetch it on every later state change; a probe measured 6 fetches over 5 changes
  instead of 1. The reconciler therefore remembers such keys (`abandoned`, cleared on the key's next
  fetch) and does not count them as orphans, so behaviour is exactly as before: stuck until
  invalidated. Test: `process: a fetch that interrupts itself is not retried …`.
- **A fetch in flight** is never an orphan: its fiber is in `inflight` until after its outcome is put.
  Test: `process: a fetch in flight is not taken for an orphan, however often state changes`.
- **The same query's `process` run twice in one store** (a wiring mistake): each reconciler has its own
  `inflight`, so each takes the other's fetch for an orphan and can fetch it again, up to 2× the fetches.
  Before, the second one mostly saw a loading entry and skipped it.

No new per-put work. Each reconcile does one more `Set.has` and property read per derived entry, and
each fetch one `Exit` check and one `Set.delete`. A benchmark of 20 000 puts against a query deriving
1, 50 and 200 keys, alternating old and new over 15 rounds, measured medians of 92.0/91.2 ms,
194.7/194.4 ms and 684.9/668.2 ms (old/new). That is no difference beyond noise.

### 3. Restore (`types.ts`, `history.ts`, `query.ts`)

A store config can now carry `restore?: (state: S) => S`, which turns a state this store's processes
didn't produce into one they can resume from. `makeStore` ignores it. The debugger applies it to imported
and committed states. katha/query supplies it:

```ts
makeStore({ initialState, reduce, process, restore: makeRestoredState });
```

`makeRestoredQueries(queries)` turns `isFetching` entries into stale ones, keeping their data. It drops
`pending` intents with their targets made stale, as `mutation/error` does, and turns pending runs into
errors (`RESTORED_INTERRUPTED`). It keeps `settling` intents, which only wait on the refetch the
reconciler makes. It returns the same state when nothing is in progress. `makeRestoredState` applies it
to the `queries` slice.

In the debugger, `makeDevtoolsReducer(reduce, restore)` appends a `set` step labelled `restored` after an
import or commit when `restore` changes the live state. It is not folded in silently: the debugger shows
what was taken back, and skipping the step shows the state as imported. The step is added in the same
reduction as the import, so no process ever sees the unrestored state.

**Why on the store config.** The hook is generic and typed by `S`. It describes the store (its reducer
and processes), not the debugger. It reaches the debugger through `instrument`, which already gets the
config, so attaching the debugger through `layer` needs no extra wiring. The debugger core never imports
katha/query. It is also where hydration/SSR would look for it later. Putting it on `makeDevtools`
options instead would need an untyped `(state: unknown) => unknown`, and a store could not declare it
once for every tool.

**Limits.** A commit while a fetch is really in flight restores the entry stale, so the reconciler
interrupts and refetches it: one extra request. Committing is a debugger action, so this is acceptable.
Skipping a `mutation/success` (not import or commit) still strands its intent, because restoring on a
skip could not tell a stranded intent from one whose handler is still running. Without `restore` on the
config, import and commit behave as before, apart from fix 2.

### 4. Causes and handler runs for fetches and mutations (`trace.ts`, `instrument.ts`, `query.ts`)

**Causes.** With a debugger attached, a fetch's `started`, `success` and `error` link to the action
whose reduction produced the state the reconciler fetched for: `nav/select → started, success`, or
`mutation/success → started, success` for the refetch a mutation causes. State changes still decide
_when_ the reconciler runs; only _which action_ is new.

`HandlerTracer` gains an optional `causeOf(state)`. The debugger answers it from a `WeakMap` from
state object to action, filled where states are made: in the instrumented reducer (live, and the
frozen view while travelling), and when going live releases held actions (their states come from the
debugger's fold, not the store's reducer). The first producer wins, since an action that returns the
state unchanged didn't cause it. The reconciler reads `ctx.select()` as before, looks up its cause and,
if there is one, runs that reconcile under `withTrigger(cause)`. The fetch fiber it forks inherits the
trigger, so `success` / `error` link too.

States the debugger shows while live with no transition have no cause, even when the object is an older
state some action did produce (skipping a `success` resurfaces the `started` state). These are a skip,
an edit, a restore, and a commit. The instrument remembers the state the last live override set, and
`causeOf` returns nothing for it until going live releases held actions. So the orphan refetch after a
skip, and the refetch after a commit's `restored` step, are unlinked: the debugger operation caused
them, not an action. An invalidation held while travelling and released on going live does cause its
refetch.

**Why not subscribe to transitions in the reconciler** (the first idea above). Its state stream and a
transitions subscription are two queues with no ordering between them. Under the debugger,
`processState` is set before the matching transition is published, and `select()` reads the store,
which can be ahead of both. The reconciler would often reconcile before learning the action, and fork
the fetch with no cause or the previous one. The cause it needs is that of the exact state it acts on.
The reducer is the only place that knows it synchronously, and the debugger owns the reducer.

**Why not publish the debugger's state-only changes as transitions** (the alternative). The reconciler
would need a second, transitions-driven mode under the debugger. Every process, not just katha/query,
would see a synthetic override action on `ctx.transitions` (loggers, `take`, custom listeners). And
`select()` can still be ahead of the transition being handled, so the race above remains. A skip would
also look like an action caused the refetch.

**Handler runs.** `HandlerKind` gains `query` and `mutation`, and run events an optional `label`
(`query:key`, the mutation's name), which the debugger shows next to the kind and in the timeline bar's
title (`runName`).

- A **fetch** is a `query` run from fork to end: `completed`, `failed` (its `error` was put), or
  `interrupted` (the reconciler interrupted it, or it interrupted itself). Its trigger is the cause, or
  the fetch's own `started` when there is none, so it lands on that step in the debugger.
- A **mutation run** is a `mutation` run triggered by its `run` action: `completed`, `failed` (the run
  failed and `error` was put), or `interrupted`. A `leading` mutation's trigger dropped while busy is
  a `dropped` run.

The machinery is `forkReported` in `trace.ts`: `started` before the fork, `ended` from a fiber
observer, the same shape as `forkTraced` in the combinators.

**Only with a debugger.** Both processes read `CurrentHandlerTracer` once, when they start (a process's
environment is fixed then). Without a tracer the reconciler runs as before: `select`, then reconcile,
with no trigger provided, no lookup and no run events. The mutation listener forks the handler as
before, and now skips the per-run reference read `withTriggerIfTraced` used to make (that helper is
removed). Per fetch, `doFetch` returns its outcome: one extra branch. A benchmark of 20 000 puts
against a query deriving 1, 50 and 200 keys, no debugger, alternating old and new over 15 rounds,
measured medians of 93.3/90.6 ms, 147.5/150.2 ms and 344.7/347.1 ms (old/new). Every round made
exactly 20 000 reconcile passes and M fetches in both. That is no difference beyond noise.

**A debugger fix it needed.** `syncStore` overrode the store whenever a debugger action other than
`devtools/recorded` left the debugger's visible state different from the store's. A handler event
(`devtools/handler`) arriving before the store's latest transition was recorded did exactly that: it
overrode the store with the debugger's not-yet-current live state and took the transition back for
good. It now overrides only when the action changed the visible state or the travelling flag. A plain
`takeEvery` handler that puts and then ends was enough to hit it: 20 puts left `count: 2` where `0`
was right. Test: `a handler that puts and ends doesn't take the store back`
(`devtools_instrument_test.ts`, fails on the old `syncStore`). Fetch runs' `ended` events hit it
every time, which is how it surfaced.

Tests (`8: …` in `devtools_query_test.ts`): the select → started → success chain and its completed
`query` run; a failed fetch; the refetch after a mutation linked to `mutation/success`, with the
`mutation` run; a fetch the reconciler interrupts shows as `interrupted`, its refetch linked to the
invalidation; an invalidation held while travelling causes its refetch on going live; skip and commit
recovery fetches have no cause and run on their `started`; a `leading` mutation's dropped trigger;
without a debugger, fetches and mutation runs see no `CurrentTrigger`. The fix 2 and 3 tests pass
unchanged.

**Limits.** A cause is per reconcile, not per entry. If two state-changing actions are reduced before
one reconcile reads the state, the fetch links to the later one, though the earlier may be why the key
is wanted. Primitive states (not objects) get no cause.

### Sweep

`sweep: …` in `devtools_query_test.ts` runs 30 interleavings of state churn around a fetch landing
while live, and 30 of a jump into the past before and after a fetch lands, then going live. All 60
assert exactly one fetch, and the suite passed 8 runs in a row. As in the spike, the sweep also passes
without fix 1. The lag is real, and the read-your-writes tests show it, but these interleavings don't
turn it into a double fetch. Fix 1 makes it impossible rather than unlikely.

## Ranked recommendations

1–3 and 5 are done (above); 4, 6 and 7 remain.

1. ✅ **Make `processCtx.select` read-your-writes while live** (`instrument.ts`, a few lines). It is the
   precondition for 2, and keeps the debugger from changing how processes behave.
2. ✅ **Refetch orphaned `isFetching` entries in the reconciler** (`query.ts`, one line, tried and
   green). It fixes stuck loading after skip, commit, import and restore.
3. ✅ **Add a restore hook plus `makeRestoredQueries`** for imported and committed states. It fixes
   stranded intents and pending mutations, which (2) can't.
4. **Freeze or flag app input while travelling.** Show held actions and offer release or discard on
   going live, so mutations don't fire later, out of context.
5. ✅ **Give reconciler puts a cause**, for the debugger's chains. Done with fetch and mutation handler
   runs (fix 4).
6. **Measure "updated N ago" against the viewed step** in `query-inspector.ts`, and document that
   staleness must stay out of the reducer if `staleTime` arrives.
7. **Document serialisability**: query data and mutation variables must be JSON, or go through the
   Schema codec.
