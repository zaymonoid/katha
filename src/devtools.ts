/**
 * Store debugger for katha — time travel, action skipping, state diffs,
 * causality tracing and session export, built on a katha store of its own.
 *
 * ```ts
 * const devtools = makeDevtools<State, Action>();
 * const store = yield* makeStore(devtools.instrument({ initialState, reduce, process }));
 * panel.devtools = devtools.handle;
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
  isSkipped,
  isTravelling,
  liveState,
  makeDevtoolsReducer,
  makeDevtoolsState,
  stateAtIndex,
  stateOfAction,
  toSession,
  viewedIndex,
  visibleState,
} from "./devtools/history.ts";
export type { Devtools, DevtoolsOptions } from "./devtools/instrument.ts";
export { makeDevtools, OVERRIDE } from "./devtools/instrument.ts";
export type {
  ExtensionMessage,
  Inbound,
  KathaMeta,
  LiftedState,
  Outbound,
  PerformAction,
  ReduxAction,
  ReduxDevtoolsConnection,
  ReduxDevtoolsExtension,
  ReduxDevtoolsOptions,
} from "./devtools/redux-extension.ts";
export {
  connectReduxDevtools,
  fromExtensionMessage,
  fromLiftedState,
  fromReduxAction,
  INIT_TYPE,
  parseActionString,
  planSync,
  SET_TYPE,
  seqOfActionId,
  toLiftedState,
  toReduxAction,
} from "./devtools/redux-extension.ts";
export type {
  HandlerEvent,
  HandlerKind,
  HandlerOutcome,
  HandlerTracer,
} from "./devtools/trace.ts";
export {
  CurrentHandlerTracer,
  CurrentTrigger,
  withHandlerTracer,
  withTrigger,
} from "./devtools/trace.ts";
