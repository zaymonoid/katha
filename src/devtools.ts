/**
 * The devtools model for katha — time travel, state diffs, causality tracing and
 * session export, built on a katha store of its own.
 *
 * ```ts
 * const devtools = makeDevtools();
 * const store = yield* makeStore(devtools.instrument({ initialState, reduce, process }));
 * mountDebugger({ devtools: devtools.handle }); // from @zaymonoid/katha/debugger
 * ```
 *
 * @module
 */

export type {
  ActionStep,
  Change,
  DevtoolsAction,
  DevtoolsState,
  HandlerRun,
  HandlerStatus,
  Path,
  Session,
  SetStep,
  Source,
  Step,
} from "./devtools/history.ts";
export {
  diff,
  diffAt,
  effectsOf,
  formatPath,
  handlerRuns,
  handlersOf,
  indexOfSeq,
  isTravelling,
  liveState,
  makeDevtoolsReducer,
  makeDevtoolsState,
  runError,
  stateAtIndex,
  stateOfAction,
  toSession,
  viewedIndex,
  visibleState,
} from "./devtools/history.ts";
export type {
  Devtools,
  DevtoolsHandle,
  DevtoolsOptions,
  DispatchTarget,
} from "./devtools/instrument.ts";
export { makeDevtools, OVERRIDE } from "./devtools/instrument.ts";
export type { Tab, ViewAction, ViewState } from "./devtools/view.ts";
export type {
  HandlerEvent,
  HandlerKind,
  HandlerOutcome,
  HandlerTracer,
} from "./trace.ts";
export {
  CurrentHandlerTracer,
  CurrentTrigger,
  withHandlerTracer,
  withTrigger,
} from "./trace.ts";
