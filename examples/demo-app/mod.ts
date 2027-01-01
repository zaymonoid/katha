/**
 * The katha demo app, shared by the examples: an inbox. It knows nothing of
 * devtools: each example calls {@linkcode startDemoApp} with its own store
 * instrument layer (or none) and wires its own tools to the returned store.
 *
 * Laid out as the docs' "Structuring an app" guide: `store/` combines the
 * features, `features/inbox/` is the one feature, and this file boots it.
 */

import type { StoreHandle } from "@zaymonoid/katha";
import { Layer, ManagedRuntime } from "effect";
import { makeFakeMailApi } from "./features/inbox/api.ts";
import { makeInboxApp } from "./features/inbox/inbox-view.ts";
import { seed } from "./features/inbox/seed.ts";
import type { AppAction, AppState } from "./store/state.ts";
import { AppStore, AppStoreLive, attach, store } from "./store/store.ts";

export type { AppAction, AppState };

export interface DemoAppOptions {
  /**
   * A layer that instruments the app's store (it provides `StoreInstrument`),
   * e.g. `makeDebugger().layer`.
   * Default: none, the plain store.
   */
  readonly instrument?: Layer.Layer<never>;
  /** The page's heading, after "katha". Default `demo`. */
  readonly title?: string;
}

/**
 * Build the app's store on a fake mail server (instrumented by
 * `options.instrument`, if given) and define `<demo-app>`, which renders it.
 * Returns the store's handle — usable at once, it attaches when the store is
 * built — for the caller's tools. Call it once per page.
 */
export const startDemoApp = (options: DemoAppOptions = {}): StoreHandle<AppState, AppAction> => {
  const app = AppStoreLive.pipe(Layer.provide(makeFakeMailApi(seed)));
  const runtime = ManagedRuntime.make(
    options.instrument ? app.pipe(Layer.provide(options.instrument)) : app,
  );
  runtime
    .runPromise(AppStore)
    .then(attach)
    .catch((error) => console.error("Store failed to start", error));
  customElements.define("demo-app", makeInboxApp(options.title ?? "demo"));
  return store;
};
