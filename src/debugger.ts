/**
 * The katha debugger: a devtool for a whole katha instance, its store,
 * processes and actions. Time travel, state diffs, causality tracing, handler
 * runs and session export, built on a katha store of its own.
 *
 * ```ts
 * import { makeDebugger } from "@zaymonoid/katha/debugger";
 * import { mountDevtool } from "@zaymonoid/katha/devtools-shell";
 *
 * const appDebugger = makeDebugger();
 * const store = yield* makeStore(appDebugger.instrument({ initialState, reduce, process }));
 * mountDevtool(appDebugger);
 * ```
 *
 * Instrumenting needs no UI library: the view (`<katha-debugger>`, Lit) loads
 * the first time the Debugger tab opens.
 *
 * @module
 */

export type { KathaDebugger } from "./devtools/debugger-element.ts";
export type { Devtool } from "./devtools/devtool.ts";
export type {
  ActionStep,
  Change,
  DebuggerAction,
  DebuggerState,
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
  makeDebuggerReducer,
  makeDebuggerState,
  runError,
  stateAtIndex,
  stateOfAction,
  toSession,
  viewedIndex,
  visibleState,
} from "./devtools/history.ts";
export type {
  Debugger,
  DebuggerHandle,
  DebuggerOptions,
} from "./devtools/instrument.ts";
export { makeDebugger, OVERRIDE } from "./devtools/instrument.ts";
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
