/// <reference lib="deno.ns" />

/**
 * Render smoke tests for `<query-devtools>`: self-contained shadow DOM,
 * configurable trigger and dock placement, invalidation.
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
} from "../src/query.ts";
import type { StoreHandle } from "../src/types.ts";

const { QueryDevtools } = await import("../src/query-devtools.ts");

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
    put: (a) => put.push(a),
    subscribe: () => () => {},
    getState: () => state,
  };
  return { handle, put };
};

const mount = async (setup: (el: InstanceType<typeof QueryDevtools>) => void = () => {}) => {
  const { handle, put } = makeFakeStore();
  const el = document.createElement("query-devtools");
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

const classes = (root: ShadowRoot, selector: string) =>
  [...(root.querySelector(selector)?.classList ?? [])].sort();

Deno.test({
  name: "<query-devtools> renders into its own shadow root, bottom-right by default",
  ...sanitize,
  fn: async () => {
    const { el, root, click } = await mount();
    assertEquals(el.childElementCount, 0, "nothing in the light DOM");
    assert(root.adoptedStyleSheets.length > 0 || root.querySelector("style"), "own styles");
    assertEquals(el.getAttribute("button-position"), "bottom-right");
    assertEquals(el.getAttribute("position"), "bottom");
    assert(classes(root, ".trigger").includes("bottom-right"));
    assertEquals(root.querySelector(".trigger .count")?.textContent, "2");

    await click(".trigger");
    assert(classes(root, ".panel").includes("bottom"));
    assert(!classes(root, ".trigger").includes("over-panel"), "bottom trigger stays put");
    el.remove();
  },
});

Deno.test({
  name: "<query-devtools> places trigger and dock from attributes or properties",
  ...sanitize,
  fn: async () => {
    const fromAttrs = await mount((el) => {
      el.setAttribute("button-position", "top-left");
      el.setAttribute("position", "top");
    });
    assertEquals(fromAttrs.el.buttonPosition, "top-left");
    assert(classes(fromAttrs.root, ".trigger").includes("top-left"));
    await fromAttrs.click(".trigger");
    assert(classes(fromAttrs.root, ".panel").includes("top"));
    assert(
      classes(fromAttrs.root, ".trigger").includes("over-panel"),
      "a top trigger moves off a top-docked panel",
    );
    await fromAttrs.click(".close");
    assert(!classes(fromAttrs.root, ".trigger").includes("over-panel"));
    fromAttrs.el.remove();

    const fromProps = await mount((el) => {
      el.buttonPosition = "bottom-left";
    });
    assertEquals(fromProps.el.getAttribute("button-position"), "bottom-left", "reflected");
    assert(classes(fromProps.root, ".trigger").includes("bottom-left"));
    fromProps.el.remove();
  },
});

Deno.test({
  name: "<query-devtools> falls back to the defaults for unknown placements",
  ...sanitize,
  fn: async () => {
    const { el, root, click } = await mount((el) => {
      el.setAttribute("button-position", "middle");
      el.setAttribute("position", "left");
    });
    assert(classes(root, ".trigger").includes("bottom-right"));
    await click(".trigger");
    assert(classes(root, ".panel").includes("bottom"));
    el.remove();
  },
});

Deno.test({
  name: "<query-devtools> lists entries, shows the selected one and invalidates its query",
  ...sanitize,
  fn: async () => {
    const { el, root, put, click } = await mount();
    await click(".trigger");
    await click(".group-row");
    const keys = [...root.querySelectorAll(".entry .key")].map((n) => n.textContent);
    assertEquals(keys, ["an", "ap"]);

    await click(".entry");
    assertEquals(root.querySelector(".detail-key")?.textContent, "an");
    assert(root.querySelector(".data")?.textContent?.includes("banana"));

    await click(".invalidate");
    assertEquals(put, [invalidateQuery("fruitSearch")]);
    el.remove();
  },
});
