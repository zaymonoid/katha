/**
 * Debuggers for the stores in snippets/, which start themselves when their module loads. Their code
 * is printed on the pages, so it has no debugger.
 *
 * makeStore asks StoreInstrument how to wrap its config. This module replaces the default answer,
 * which Effect keeps after the first use. Stores from run-store.ts give their own answer.
 */
import { type Action, type StoreHandle, StoreInstrument } from "@zaymonoid/katha";
import { type Debugger, liveState, makeDebugger } from "@zaymonoid/katha/debugger";

const unclaimed: Debugger[] = [];

const instrument: StoreInstrument = (config) => {
  const appDebugger = makeDebugger();
  unclaimed.push(appDebugger);
  return appDebugger.instrument(config);
};
Object.assign(StoreInstrument, { defaultValue: () => instrument });

/**
 * The debugger of the store that has just started. A module that calls this function imports this
 * file, then one snippet's store, and calls the function at its top level.
 */
export const claimDebugger = (): Debugger => {
  const [appDebugger, ...others] = unclaimed.splice(0);
  if (appDebugger === undefined || others.length > 0) {
    throw new Error(`Expected one new store, found ${others.length + (appDebugger ? 1 : 0)}`);
  }
  return appDebugger;
};

/** The state that the store returns to when its debugger stops travelling. */
export const liveStateOf = <S, A extends Action>(
  store: StoreHandle<S, A>,
  appDebugger: Debugger,
): S => (liveState(appDebugger.handle.getState()) as S | undefined) ?? store.getState();
