# Store debugger research: what the best state devtools do, and what katha should take

Status: research notes for the debugger spike (branch `bb/build-store-debugger-prototype-…`, core at `0d22ddb`).
Scope: Redux DevTools, redux-saga monitors, XState/Stately, Vue devtools + Pinia, Elm's debugger,
MobX, Zustand, Jotai, Effect DevTools/tracing, TanStack Query devtools, Reactotron, Apollo devtools.

**How the sources were checked.** Claims with a link were checked against that page in December 2026.
Claims marked _(k)_ come from general knowledge of the tool. They were not re-verified, usually because
the docs page has moved or could not be fetched. Treat them as likely but not certain.

---

## 0. What the spike is, in one paragraph

The debugger's state is a katha store. `DevtoolsState<S, A>` holds:

- `base`: the state before the first step
- `steps`: what happened after it — `ActionStep` (an action) or `SetStep` (a state edit, or a paused run)
- `states`: the state after each step, kept so jumping is cheap
- `skipped`, `cursor`, `recording`, `maxAge`

`makeDevtoolsReducer(reduce)` is Redux DevTools' "lifted reducer". It refolds the user's reducer for
skip and import.

`instrument(config)` wraps a store config. It records each transition into the debugger store. While the
debugger is travelling, it holds the debugged store at the cursor. It sets state through an
`@@katha/devtools/override` action, which a `syncStore` process puts whenever `visibleState` differs from
the store's state.

For causality, a put made under `CurrentTrigger` is linked to the triggering action through `cause`, and
`effectsOf` walks that chain. No UI ships in the core.

---

## 1. Feature matrix

Legend: ✓ has it · ~ partial or plugin-only · – no · **katha** is the current spike (core only, no panel).

| Feature                                 | Redux DT                  | saga monitor        | XState / Stately   | Vue / Pinia | Elm                                       | MobX                                   | Zustand / Jotai                | Effect DT           | TanStack Q                   | Reactotron      | Apollo       | **katha spike**                       |
| --------------------------------------- | ------------------------- | ------------------- | ------------------ | ----------- | ----------------------------------------- | -------------------------------------- | ------------------------------ | ------------------- | ---------------------------- | --------------- | ------------ | ------------------------------------- |
| Action/event log                        | ✓                         | ✓                   | ✓                  | ✓ timeline  | ✓                                         | ✓ spy                                  | ✓ (via Redux DT)               | –                   | –                            | ✓               | –            | ✓ `steps`                             |
| State inspector + diff per step         | ✓ inspector               | –                   | ✓ snapshot         | ✓           | ✓                                         | ~                                      | ✓                              | –                   | ✓ data explorer              | ✓               | ✓ cache      | ✓ `diff` / `diffAt` (no UI)           |
| Jump / step (time travel)               | ✓                         | –                   | ~                  | ✓ Pinia     | ✓                                         | –                                      | ✓ Jotai `useGotoAtomsSnapshot` | –                   | –                            | ~ restore       | –            | ✓ `jumped` / `stepped`                |
| Slider / playback                       | ✓ slider _(k)_            | –                   | –                  | –           | ✓                                         | –                                      | ✓ Jotai playback interval      | –                   | –                            | –               | –            | – (the model supports it)             |
| Skip / toggle an action, re-fold        | ✓ `skip`                  | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | ✓ `skipToggled`                       |
| Commit / revert / sweep                 | ✓                         | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | ✓                                     |
| Pause recording                         | ✓ `pause`                 | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | ✓ (collapsed into one `SetStep`)      |
| **Lock** (block app dispatches)         | ✓ `lock`                  | –                   | –                  | –           | ✓ _(k)_ app frozen while viewing the past | –                                      | –                              | –                   | –                            | –               | –            | – (see §3.1)                          |
| Edit state by hand                      | ✓ _(k)_                   | –                   | –                  | ✓ _(k)_     | –                                         | –                                      | –                              | –                   | ✓ _(k)_                      | ✓ hot-swap      | –            | ✓ `stateSet` (forks history)          |
| Dispatcher (put an action by hand)      | ✓ `dispatch`              | –                   | ~ send event _(k)_ | –           | –                                         | –                                      | –                              | –                   | ✓ refetch / invalidate _(k)_ | ✓               | ✓ re-run     | ~ `handle.put` on the debugged store  |
| Export / import session                 | ✓                         | –                   | –                  | –           | ✓                                         | –                                      | –                              | –                   | –                            | –               | –            | ✓ `toSession` / `imported` (no codec) |
| Version / compatibility check on import | –                         | –                   | –                  | –           | ✓ metadata                                | –                                      | –                              | –                   | –                            | –               | –            | –                                     |
| Persist across reloads                  | ✓ `persist`               | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | –                                     |
| Dispatch call-site stack trace          | ✓ `trace`                 | –                   | –                  | –           | –                                         | –                                      | –                              | ✓ span stack        | –                            | ✓ source-mapped | –            | –                                     |
| Causality (A put B)                     | –                         | ✓ `parentEffectId`  | ✓ `sourceRef`      | –           | –                                         | ~ nested spy                           | –                              | ✓ span parent       | –                            | –               | –            | ✓ `cause` / `effectsOf`               |
| Effect / fiber tree, cancellation       | –                         | ✓ `effectCancelled` | ✓ actor tree _(k)_ | –           | –                                         | ~ reactions                            | –                              | ✓ fibers, interrupt | –                            | –               | –            | –                                     |
| Sequence diagram                        | –                         | –                   | ✓                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | –                                     |
| Timings / durations                     | ~ chart _(k)_             | ✓ _(k)_             | –                  | ✓ timeline  | –                                         | ✓ `report-end.time`                    | –                              | ✓ spans             | –                            | ✓               | –            | ~ `at` only                           |
| "Why did this re-run / re-render"       | –                         | –                   | –                  | ~ _(k)_     | –                                         | ✓ `trace()` _(k)_, `getDependencyTree` | –                              | –                   | ✓ observer count _(k)_       | –               | –            | –                                     |
| Test generator                          | ✓ test tab                | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | –                            | –               | –            | –                                     |
| Action filter / sanitizers              | ✓                         | –                   | ✓ `filter`         | –           | –                                         | –                                      | –                              | –                   | ✓ filter                     | ✓ `except`      | ✓ search     | –                                     |
| Custom serialisation                    | ✓ `serialize`             | –                   | ✓ `serialize`      | –           | n/a (all data)                            | –                                      | –                              | –                   | –                            | ✓ `onBackup`    | –            | –                                     |
| Remote / out-of-process UI              | ✓ remotedev               | –                   | ✓ iframe / relay   | ✓           | –                                         | –                                      | ✓ (Redux DT bridge)            | ✓ ws to VS Code     | –                            | ✓               | ✓ VS Code ws | – (but see §2.8)                      |
| Catch reducer errors                    | ✓ `shouldCatchErrors`     | ✓ `effectRejected`  | –                  | –           | n/a                                       | ✓ `error`                              | –                              | ✓ pause on defect   | ✓ error status               | ✓               | –            | –                                     |
| Query / cache view                      | ✓ RTK Query monitor _(k)_ | –                   | –                  | –           | –                                         | –                                      | –                              | –                   | ✓                            | ✓ API calls     | ✓            | separate `query-inspector.ts`         |

Sources behind the matrix:

- Redux DevTools options (`maxAge` default 50, `trace` and `traceLimit`, `serialize`, sanitizers,
  allow/deny lists, `shouldStartLocked`, `shouldCatchErrors`, `shouldHotReload`, and the `features` flags
  `pause, lock, persist, export, import, jump, skip, reorder, dispatch, test`):
  [Arguments.md](https://github.com/reduxjs/redux-devtools/blob/main/extension/docs/API/Arguments.md)
- Redux DevTools inspector: per-step diff, and pinning part of the state to watch it.
  [inspector-monitor](https://github.com/reduxjs/redux-devtools/tree/main/packages/redux-devtools-inspector-monitor)
- Redux DevTools test tab: generates assertions from `action`, `prevState` and `curState` through
  templates. [test-tab](https://github.com/reduxjs/redux-devtools/tree/main/packages/redux-devtools-inspector-monitor-test-tab)
- redux-saga monitor hooks: `rootSagaStarted`, `effectTriggered{effectId,parentEffectId,label}`,
  `effectResolved`, `effectRejected`, `effectCancelled`, and `actionDispatched` (with a `SAGA_ACTION`
  flag). [API](https://redux-saga.js.org/docs/api/#sagamonitor)
- redux-saga-devtools: structured effect view, actions/reactions view, highlighting of shared channels,
  and a "time-lined effect view for race conditions" listed as still to do.
  [repo](https://github.com/redux-saga/redux-saga-devtools)
- XState inspection events: `@xstate.actor`, `@xstate.event` (with `sourceRef`), `@xstate.snapshot` (with
  the causing `event`), and `@xstate.microstep` for transient states subscribers never see. Stately
  Inspector draws sequence diagrams from these events, accepts a hand-fed inspector from non-XState stores
  (`inspector.actor / event / snapshot`), and offers `filter` / `serialize` options.
  [inspection](https://stately.ai/docs/inspection), [inspector](https://stately.ai/docs/inspector)
- Pinia: "a timeline to track actions and mutations", "time travel and easier debugging".
  [Pinia intro](https://pinia.vuejs.org/introduction.html). Vue devtools plugin API (custom inspectors,
  timeline layers): [plugins/api](https://devtools.vuejs.org/plugins/api)
- Elm debugger, from source:
  - Export writes `{metadata, history}`.
  - Import checks the metadata before loading (`assessImport`, `badMetadata`, `corruptImport`).
  - Replay uses `pureUserUpdate = Tuple.first (update msg model)`, which drops commands, so scrubbing
    and import never re-run effects.

  [Debugger/Main.elm](https://github.com/elm/browser/blob/master/src/Debugger/Main.elm)
- MobX: `spy` events (action, reaction, scheduled-reaction, error, report-end with `time`), plus
  `getDependencyTree` and `getObserverTree`. [analyzing-reactivity](https://mobx.js.org/analyzing-reactivity.html).
  `trace()` logs why a derivation re-ran, and `trace(true)` breaks into the debugger _(k)_.
- Jotai: `snapshotHistoryLimit` (recommended ~30), `timeTravelPlaybackInterval`, and `useGotoAtomsSnapshot`
  as the time-travel primitive. [devtools](https://jotai.org/docs/tools/devtools). Zustand's `devtools`
  middleware bridges to the Redux DevTools extension and names actions through `set(…, false, "name")`
  _(k)_. Its docs page could not be fetched.
- Effect DevTools:
  - The app connects out over a websocket (`DevTools.layer()`, default `localhost:34437`), which is the
    reverse of a normal debugger, "so web apps that can't expose ports" work.
  - It has a tracer tab showing spans live.
  - While paused it shows the fiber's context and span stack, and lists the running fibers with
    interrupt buttons.
  - It can pause on a defect.

  [devtools](https://effect.website/docs/getting-started/devtools/),
  [vscode-extension](https://github.com/Effect-TS/vscode-extension). `Effect.withSpan` keeps the effect's
  type; spans get attributes, `annotateCurrentSpan` adds more, and they nest through `parentId`.
  [tracing](https://effect.website/docs/observability/tracing/)
- TanStack Query devtools: floating and embedded panels, filtering and data search, a mutations view since
  v5, and a lazy production build. [devtools](https://tanstack.com/query/latest/docs/framework/react/devtools)
- Reactotron: dispatch actions, replay, hot-swap state, `onBackup` / `onRestore` transforms, `except`
  filters (its example hides redux-saga `EFFECT_*` noise), custom commands, and saga stack traces.
  [docs](https://docs.infinite.red/reactotron/), [redux plugin](https://docs.infinite.red/reactotron/plugins/redux/)
- Apollo: cache inspector searchable by field or value, watched-query and mutation inspectors with re-run,
  and a VS Code websocket bridge for React Native and Node.
  [developer-tooling](https://www.apollographql.com/docs/react/development-testing/developer-tooling)

**Takeaway.** On the reducer-history axis the spike already matches Redux DevTools' lifted model: skip,
commit, sweep, pause and import. It lacks almost everything on the **process** axis, which is where
katha differs from Redux. Only the saga monitor, XState and Effect DevTools cover that axis, and each
covers only part of it.

---

## 2. Top ideas, ranked by value for katha

Ranking criterion: what only katha can do well because it runs on Effect, as opposed to features any
Redux clone could add. The first three share one change to `forkHandler`, so they are cheap together.

### 2.1 A handler timeline from fibers, including cancellation (saga monitor × Effect DevTools)

**Why it's #1.** In katha the confusing part is the concurrency strategy: `takeLatest` interrupted the
previous fetch, `takeLeading` dropped the trigger, `debounce` swallowed three. Redux DevTools shows only
the actions; it cannot show the gap between them. redux-saga needed a bespoke `sagaMonitor` protocol to
learn about effects. Effect already has fibers, `Exit`, and interruption causes.

**Mapping.**

- **Chokepoint.** Every combinator forks through `forkHandler` in `src/defects.ts`. Wrap the handler there:
  `withTrigger(action)` plus `Effect.onExit` reporting to a `HandlerMonitor` service. The service is a
  `Context.Reference` whose default is a no-op, so it costs nothing without devtools, the same way
  `CurrentTrigger` works.
- **Events** (data, not callbacks):
  - `{ kind: "started", run, combinator: "takeLatest", trigger, fiberId, at }`
  - `{ kind: "ended", run, exit: "success" | "failure" | "interrupted", by?, at }`
  - `{ kind: "dropped", trigger, combinator: "takeLeading" | "debounce" }` — a trigger that started no
    run, so the panel can show "ignored".
- **Who interrupted.** `takeLatest` knows the action it is about to start for when it calls
  `Fiber.interrupt(inflight)`. Record that action as `by`. Run the interrupt under `withTrigger(next)` and
  read the trigger in the monitor, or pass `by` explicitly.
- **Model.** Add `runs: readonly Run[]` to `DevtoolsState` (or a sibling store), with actions
  `devtools/runStarted` and `devtools/runEnded`. `Run` refers to steps by `seq`, as `cause` does, so it
  can share `seqOfAction` and survives `trim` the same way.
- **Pure selectors** to test: `runsOf(h, seq)`, `lanes(h)` (one lane per combinator × action id), and
  `cancellations(h)`.
- **Alternative: spans instead of a bespoke monitor.** Run handlers under
  `Effect.withSpan("katha.takeLatest", { attributes: { "katha.action": id } })`. Devtools then provides a
  `Tracer` that turns span start and end into debugger actions. Effect DevTools, OpenTelemetry and
  Stately's OTLP relay get the same data for free, and user spans inside handlers nest under the run.
  The cost is that the span API is less exact about "dropped", and sequence numbers have to travel as
  attributes.

  **Recommendation:** use spans as the transport and a pure `spanToRun` mapping in history. katha gains
  observability for everyone, and the debugger is just one consumer.

### 2.2 Wire causality for real, then draw it as a sequence diagram (XState)

The core has `CurrentTrigger`, `withTrigger` and `effectsOf`. **No combinator calls `withTrigger` yet**:
`grep` finds it only in `trace.ts` and `instrument.ts`. Today `cause` is set only when user code wraps
handlers itself, so the docstring in `trace.ts` promises more than the code does. Wrapping in
`forkHandler` (§2.1) fixes this in one place.

Next, a sequence-diagram view like Stately's. Lanes are `handle`, `store`, and one per handler run.
Arrows run `step(seq) → run → step(cause = seq)`. Everything needed is already in `steps[].source`,
`steps[].cause` and `runs` (§2.1). The pure function is `sequenceOf(h, range) → Lane[] / Arrow[]`; the UI
only draws it. XState's `microstep` idea also maps here: when a process puts several actions
synchronously, the UI only sees the last state. The step list already shows every intermediate state, so
say so in the docs.

### 2.3 Replay determinism checks (refold and compare)

Skip, import and "fold onto live while travelling" all _replay_ the user's reducer. An impure reducer
(`Date.now()`, `Math.random()`, mutating its input) silently corrupts all three. Elm makes the problem
impossible by construction; katha can only detect it.

- `checkDeterminism(reduce, h): Divergence | undefined` is pure. It refolds from `base` and compares each
  result with the recorded `states[i]` using `diff`. The first non-empty diff gives
  `{ seq, changes }`, meaning "reducer not deterministic at step 42: `items[3].id` differs".
- A cheaper check runs at record time. In `instrument`'s reduce wrapper, while devtools are attached,
  call `userReduce` twice on the same input and compare, like React StrictMode's double invoke. Freeze
  the input in dev (`Object.freeze`, deep) to catch mutation where it happens, as Immer does.
- Shown as a badge on the step, plus a `devtools/divergenceFound` action so the panel stores it.

This is high value and low cost: the code is about 30 lines and pure, and it guards the purity
assumption the whole spike rests on.

### 2.4 A test generator for reducers _and_ sagas

Redux DevTools' test tab emits `expect(reducer(prev, action)).toEqual(cur)` from templates. katha can go
further because a saga's observable behaviour is just "given trigger T, these puts happen":

- `makeReducerTest(session, range): string`. This is pure and emits a `Deno.test` that folds the
  range's actions over the state before the range and asserts the final state, or each state if asked.
- `makeSagaTest(h, seq): string` uses `effectsOf(h, seq)` and the runs from §2.1 to emit a test that
  boots `makeStore` with the user's process, puts the trigger, collects transitions until the effect set
  has been seen, and asserts the ids and payloads of the actions put. Services (`fetchResults`) are left
  as a `Layer` stub with a `// TODO provide` comment and the recorded payloads pasted in. The recording
  becomes the mock.
- Both are plain string builders, which are easy to snapshot-test. A panel button copies the output.

### 2.5 Hold the processes while travelling ("lock", done the Effect way)

This is §3.1's fix, and it ranks high because the current behaviour is surprising. The options other
tools use:

- Redux `lock`: block all non-monitor dispatches.
- Elm: the app is frozen while you view the past _(k)_, and replay drops `Cmd`s
  ([source](https://github.com/elm/browser/blob/master/src/Debugger/Main.elm)).

For katha, add a `DevtoolsOptions.whileTravelling: "record" | "hold"`:

- `"record"` is today's behaviour.
- `"hold"` gates `handle.put` and `tracedPut` on an Effect latch (or `Deferred`) that opens when the
  cursor returns to `null`. Puts queue up and apply in order on `devtools/live`. Handlers stay alive
  (nothing is interrupted, so nothing is lost) but cannot affect state.
- The gate is pure to decide (`isTravelling(h)`) and effectful only at the edge, in `instrument`.

The override must also stop being a normal transition that user processes see; see §3.2.

### 2.6 Export that round-trips: codec, fingerprint, sanitisers

The spike's `Session` is "plain data, hopefully". Effect state often isn't plain: `Option`, `Exit`,
`Cause`, `Date`, `Map`, `HashMap`, `Data.Class`, and fiber references in process-local maps. Prior art:
Redux's `serialize` (replacer, reviver, extended types), XState's `serialize`, Reactotron's `onBackup` /
`onRestore`, and Elm's metadata check on import.

For katha:

- `makeDevtools({ schema: { state: Schema<S>, action: Schema<A> } })`. Export runs
  `Schema.encode(SessionSchema(state, action))`; import decodes, so the parse errors are typed. Without a
  schema, fall back to JSON and mark the export lossy.
- Add a `fingerprint` to `Session` (for example a hash of the encoded action-id union and
  `initialState` keys, or a user-supplied `version`). Importing a mismatch warns like Elm's
  `badMetadata` instead of refolding garbage.
- `actionSanitizer`, `stateSanitizer` and `filter` / denylist, which matter for `query/*` noise and for
  secrets. These are pure, and applied only at the export / bridge edge, never to the in-memory
  history, so time travel stays exact.

### 2.7 Query-cache timeline (TanStack × Pinia timeline)

The query module (`src/query.ts`) has rich, structured actions: `started`, success, error, `invalidate`,
mutation runs, optimistic `overlays` with `pending` and `settling` phases. A per-key lifecycle lane says
far more than a flat action log. Example: "`todos/["all"]` loading 120 ms → success → invalidated by
`addTodo` → refetch → overlay settled".

- Pure: `queryTimeline(h): Map<queryName, Map<key, Segment[]>>`, derived from `steps` (the actions'
  `data.query` / `data.key`) and `states`. It needs no new recording.
- Add a timeline tab to the existing `query-inspector.ts`. Clicking a segment `jumped`s to the step.
- With §2.1, segments that ended by interruption ("response predates invalidation", per the table in
  `query.ts`) can be drawn as cancelled, not as missing.

### 2.8 Remote debugging over a channel (Effect DevTools' "app connects out")

Because the debugger _is a store_, a remote panel is just a bridge. Its state goes out and its actions
come in. Prior art: Effect DevTools (the app dials out over a websocket), Apollo and Redux remotedev, and
Stately's iframe and relay.

- `bridge(transport): Process<DevtoolsState, DevtoolsAction>`. It subscribes to the debugger store's
  `transitions` and sends **deltas** (`recorded` steps, cursor and skip changes), not whole states,
  encoded with the codec from §2.6. It puts the incoming `DevtoolsAction`s. The transport is an Effect
  `Socket`, a `BroadcastChannel` (a second tab), or `postMessage` (a browser extension).
- A cheap extra: a **Redux DevTools extension adapter**. Zustand and Jotai get a mature UI for free by
  talking to `window.__REDUX_DEVTOOLS_EXTENSION__.connect()` _(k)_, and katha's lifted model maps
  almost 1:1. Map `JUMP_TO_ACTION` to `jumped`, `TOGGLE_ACTION` to `skipToggled`, `COMMIT`, `ROLLBACK`
  (revert) and `IMPORT_STATE` likewise. Inbound and outbound are both pure maps.

### 2.9 "Why did this re-render" and selector attribution (MobX `trace` / dependency tree)

katha's UI bridges (`useSelector`, Lit `fromStore`) deep-compare selector output. So the question
"which step made this component re-render, and through which path?" is answerable:

- In dev, wrap selectors in a read-tracking proxy to record the paths they read (MobX's
  `getDependencyTree`, done per selector).
- Pure: `affected(changes: Change[], reads: Path[]): boolean`, which compares path prefixes, joined
  against `diffAt` for each step. The panel shows "step 57 re-rendered `<TodoList>` via
  `todos[2].done`".
- The bridges report "rendered because of selector X" events to an optional devtools
  `Context.Reference`, or plain callback for the UI side, which has no Effect.

This is more work and touches `react.ts` / `lit.ts`, so it comes after the process-side features.

### 2.10 Small things worth taking

- **Pinned path** (Redux inspector): `watchPath(h, path)` lists the steps that changed it. This is a
  pure filter over `diffAt`.
- **Reducer and handler defects as steps**: Redux `shouldCatchErrors`, Effect's "pause on defect". The
  defect policy in `defects.ts` already logs at every isolation point. Also report to the monitor and
  draw a red step.
- **Dispatch-site trace**: Redux `trace` takes `new Error().stack` on dispatch, which is costly. In
  katha, take it in `handle.put` only (process puts already have span context from §2.1), behind
  `trace: true`.
- **Persist** across reloads (Redux `persist`): keep the session in `sessionStorage`, encoded with the
  §2.6 codec, and import it on boot. This is a `Process` on the debugger store.
- **Playback** (Redux slider, Jotai `timeTravelPlaybackInterval`): an Effect `Schedule` driving
  `stepped {by: 1}` until live. This is a process on the debugger store, a natural dogfood.

---

## 3. Pitfalls in the spike's design, and how others handle them

### 3.1 Sagas keep running while time travelling, and see the past

`instrument`'s reducer returns `state` unchanged while travelling, so every transition published to
processes carries **the cursor's state**, and `ctx.select()` returns it too. Handlers still run, still
do I/O, and still put actions; those actions are folded onto live history. A handler that reads
`transition.state` therefore makes decisions from the past and writes into the present.

The query module makes this concrete. Its reconciler runs on every `SubscriptionRef.changes(ctx.state)`
(see `src/query.ts`, around line 885). Jumping to a state where an entry is absent or stale **triggers a
real fetch** and puts `query/started`. It also refers to an `inflight` `Ref` that lives outside the
state, so it disagrees with the state you rewound to.

How other tools deal with this:

- Elm drops commands during replay and freezes the app while viewing history.
- Redux has `lock` and `pauseActionType`. In practice redux-saga users simply accept that sagas run.
- Reactotron and Jotai treat "restore" as a new state, not a view.

Fix: §2.5 `"hold"`. Also make the override invisible to processes; see the next point.

### 3.2 The override is a real transition

`@@katha/devtools/override` goes through the debugged store's `put`, so it is reduced, published on
`ctx.transitions`, and emitted by `ctx.state`. Combinators ignore it (they match by id), but raw
transition subscribers and every `SubscriptionRef.changes` consumer see time travel as a state change
and react to it, as in §3.1.

Fix options:

- (a) Let the gate from §2.5 also hold processes' view: expose a filtered `transitions` to
  `config.process` that drops override actions.
- (b) Have the bridge to the UI read `visibleState` from the debugger, instead of overriding the store.
  This is Redux's model: the _lifted_ store is what the UI subscribes to. That is a larger change to
  `instrument`; flag it to the parent.

### 3.3 Replay assumes a pure reducer and nothing checks it

Skip, import and record-while-travelling all call `userReduce` again. Elm guarantees purity by
construction; Redux documents it and hopes. katha should detect it: §2.3.

### 3.4 Export is only as serialisable as `S` and `A`

See §2.6. Effect-native state (`Option`, `Exit`, `HashMap`, class instances) does not survive
`JSON.stringify`. Actions can carry functions or Effects, for example a query entry's `fetch`. Prior
art: Redux `serialize` / `replacer`, XState `serialize`, Reactotron `onBackup`. katha's answer is
`Schema`, plus sanitisers at the edge.

### 3.5 Memory and per-record cost

- `states` holds `maxAge` (500) full states. With structural sharing this is usually cheap. But query
  data, large lists replaced wholesale, or state holding Effect values can pin a lot.
  - Redux defaults `maxAge` to 50 and calls it "critical for performance"
    ([Arguments.md](https://github.com/reduxjs/redux-devtools/blob/main/extension/docs/API/Arguments.md)).
  - Jotai recommends about 30.
  - Redux DevTools also batches sends with `latency` (500 ms).
- Each `recorded` action copies `steps` and `states` (`[...h.steps, step]`) and possibly `slice`s for
  `trim`. That is O(n) per action, and per action the store reduces at full speed. Measure with a burst
  of 10k puts. Options:
  - a ring buffer behind the same selectors
  - checkpointing: keep every Nth state and refold in between, which is what Elm's `History` does with
    chunks _(k)_
  - a lower default `maxAge`
- `effectsOf` is O(steps²) in the worst case. Index `cause → seq[]` if the panel calls it per row.

### 3.6 Identity-based bookkeeping

- `fromProcess` is a `WeakMap<Action, …>`. If the same action object is put once by a process and once
  through the handle (a module-level constant like `{ id: "tick" }`), the second put is labelled
  `process`.
- `seqOfAction` links `cause` to the _latest_ step holding that object by reference. A constant trigger
  action put repeatedly links effects to the wrong occurrence.

Fix: carry the trigger's `seq` (or a per-transition id) in `CurrentTrigger` instead of the action
object. The recorder knows each action's seq when it records it, and the gate from §2.5 or the monitor
from §2.1 can provide it. Alternatively, stamp transitions with a monotonic id in the instrument's
reduce wrapper.

### 3.7 Recording lags the store

Transitions are taken by a forked fiber and put into the debugger store. `syncStore` deliberately
ignores `recorded` because "the store may already be past the state it carries". This is right, but
UIs that read the debugged store and the debugger together can see them out of step by a few actions.
Redux avoids this because the lifted store _is_ the store. Document it, or move recording into the
reduce wrapper. The wrapper is synchronous and runs in reducer order; it cannot `yield*`, but it could
append to a buffer that the recorder drains.

### 3.8 Processes are not part of the session

The `Session` is `base` + `steps`. Replaying it rebuilds state, not process-local memory: the query
`inflight` map, `takeLeading`'s "busy" flag, debounce timers. After import or `committed`, processes
and state can disagree.

- Elm has no process-local state.
- XState snapshots persisted actor state through `getPersistedSnapshot` _(k)_.

For katha the honest position is: import is for **inspection**. Replaying side effects needs a
recorded-services `Layer` (see §2.4). Say so in the panel, and default `"hold"` on after an import.

### 3.9 Debugger lifecycle and visibility

- The debugger store lives inside the instrumented store's root process, so a crash or scope close of
  the debugged store takes its history with it. That is exactly when you want to look at the history.
  Remote and persist (§2.8, §2.10) mitigate this. An `onExit` could also snapshot the session somewhere.
- `instrument` must be "used once". Several stores need several `makeDevtools()` instances, and a panel
  must choose between them. Redux keys instances by `name` / `instanceId`; Effect DevTools lists
  "Clients". Add `name` to `DevtoolsOptions` early so the bridge protocol has it.

---

## 4. Suggested order

1. Wrap `forkHandler` with `withTrigger` and a span or monitor (§2.1, §2.2). This makes `cause` real and
   unlocks the timeline and cancellation views.
2. Determinism check (§2.3) and the trigger-by-seq fix (§3.6). Both are small, pure and testable.
3. `whileTravelling: "hold"` and filtering the override from processes (§2.5, §3.1, §3.2).
4. Schema codec and fingerprint (§2.6), then the bridge and Redux DevTools adapter (§2.8).
5. Test generator (§2.4) and query timeline (§2.7).
6. Render attribution (§2.9).
