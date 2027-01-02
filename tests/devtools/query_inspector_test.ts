/// <reference lib="deno.ns" />

/**
 * Render smoke tests for `<katha-query-inspector>`: self-contained shadow DOM,
 * the refresh tick following `active`, invalidation.
 */

import { Window } from "happy-dom";

// A minimal DOM before Lit loads — it reads these globals at import time.
const win = new Window();
Object.assign(globalThis, {
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  customElements: win.customElements,
});

import { assert, assertEquals } from "@std/assert";
import {
  initialQueriesState,
  invalidateQuery,
  type QueriesAction,
  type QueriesState,
  type QueryState,
} from "../../src/query.ts";
import type { StoreHandle } from "../../src/types.ts";

const { KathaQueryInspector } = await import("../../src/query-inspector.ts");

// Lit and happy-dom manage their own timers; disable Deno's leak detection.
const sanitize = { sanitizeResources: false, sanitizeOps: false };

type QState = { queries: QueriesState };

const entry = (data: unknown): QueryState<unknown> => ({
  status: "success",
  data,
  error: undefined,
  isFetching: false,
  isStale: false,
  dataUpdatedAt: Date.now(),
});

/** A fixed state; records what is put. */
const makeFakeStore = () => {
  const put: QueriesAction[] = [];
  const state: QState = {
    queries: {
      ...initialQueriesState,
      cache: { fruitSearch: { an: entry(["banana"]), ap: entry(["apple"]) } },
    },
  };
  const handle: StoreHandle<QState, QueriesAction> = {
    dispatch: (a) => put.push(a),
    put: (a) => put.push(a),
    subscribe: () => () => {},
    getState: () => state,
  };
  return { handle, put };
};

const mount = async (setup: (el: InstanceType<typeof KathaQueryInspector>) => void = () => {}) => {
  const { handle, put } = makeFakeStore();
  const el = document.createElement("katha-query-inspector") as InstanceType<
    typeof KathaQueryInspector
  >;
  setup(el);
  el.store = handle;
  document.body.appendChild(el);
  await el.updateComplete;
  const root = el.shadowRoot as ShadowRoot;
  const click = async (selector: string) => {
    (root.querySelector(selector) as HTMLElement).click();
    await el.updateComplete;
  };
  return { el, root, put, click };
};

Deno.test({
  name: "<katha-query-inspector> renders into its own shadow root and fills its container",
  ...sanitize,
  fn: async () => {
    const { el, root } = await mount();
    assertEquals(el.childElementCount, 0, "nothing in the light DOM");
    assert(root.adoptedStyleSheets.length > 0 || root.querySelector("style"), "own styles");
    assert(root.querySelector(".root"), "it renders without a trigger");
    assertEquals(root.querySelector(".trigger"), null);
    assertEquals(root.querySelector(".toolbar .count")?.textContent, "2 entries · 1 query");
    el.remove();
  },
});

Deno.test({
  name: "<katha-query-inspector> ticks relative times only while active",
  ...sanitize,
  fn: async () => {
    const { el } = await mount();
    const ticking = () =>
      (el as unknown as { _refreshInterval?: unknown })._refreshInterval !== undefined;
    assert(!ticking());
    el.setAttribute("active", "");
    await el.updateComplete;
    assert(el.active && ticking());
    el.active = false;
    await el.updateComplete;
    assert(!ticking());
    el.remove();
  },
});

Deno.test({
  name: "<katha-query-inspector> still ticks after it is moved, and not out of the page",
  ...sanitize,
  fn: async () => {
    const { el } = await mount((e) => {
      e.active = true;
    });
    const ticking = () =>
      (el as unknown as { _refreshInterval?: unknown })._refreshInterval !== undefined;
    assert(ticking());
    const elsewhere = document.createElement("div");
    document.body.append(elsewhere);
    elsewhere.append(el);
    await el.updateComplete;
    assert(ticking());

    el.remove();
    assert(!ticking());
    el.active = false;
    await el.updateComplete;
    el.active = true;
    await el.updateComplete;
    assert(!ticking(), "an update out of the page starts nothing");
    document.body.append(el);
    assert(ticking());
    el.remove();
    elsewhere.remove();
  },
});

Deno.test({
  name: "<katha-query-inspector> lists entries, shows the selected one and invalidates its query",
  ...sanitize,
  fn: async () => {
    const { el, root, put, click } = await mount();
    await click(".row.group");
    const keys = [...root.querySelectorAll(".row.entry .name")].map((n) => n.textContent);
    assertEquals(keys, ["an", "ap"]);

    await click(".row.entry");
    assertEquals(root.querySelector(".insp-head .entry-key")?.textContent, "an");
    assert(root.querySelector(".tree")?.textContent?.includes("banana"));

    await click(".invalidate");
    assertEquals(put, [invalidateQuery("fruitSearch")]);
    el.remove();
  },
});
