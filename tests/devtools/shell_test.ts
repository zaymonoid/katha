/// <reference lib="deno.ns" />

/**
 * The shared devtools shell: pure helpers, idempotent bootstrap, tabs
 * mounted in either order or alone, persisted prefs, and both real tools.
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

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { Effect } from "effect";
import { makeDebugger } from "../../src/debugger.ts";
import { initialQueriesState, type QueriesAction, type QueriesState } from "../../src/query.ts";
import type { StoreHandle } from "../../src/types.ts";
import { settle } from "../test-helpers.ts";

const shellModule = await import("../../src/devtools-shell.ts");
const {
  activeTab,
  clampHeight,
  DEFAULT_PREFS,
  ensureDevtoolsShell,
  isToggleKey,
  mountDevtool,
  orderTabs,
  parsePrefs,
  SHELL_ATTRIBUTE,
} = shellModule;
type Devtool = import("../../src/devtools-shell.ts").Devtool;
type Shell = import("../../src/devtools-shell.ts").KathaDevtoolsShell;
type DebuggerTab = import("../../src/debugger.ts").KathaDebugger;
type QueryTab = import("../../src/query-inspector.ts").KathaQueryInspector;

// Lit and happy-dom manage their own timers; disable Deno's leak detection.
const sanitize = { sanitizeResources: false, sanitizeOps: false };

const STORAGE_KEY = "@zaymonoid/katha/devtools-shell";

/** A devtool whose `load` makes (and counts) one element, kept for assertions. */
const tab = (id: string, order?: number) => {
  const element = document.createElement("div");
  const t = { id, title: id.toUpperCase(), order, element, loads: 0, load: () => element };
  t.load = () => {
    t.loads++;
    return element;
  };
  return t;
};
type TestTab = ReturnType<typeof tab>;

const removeShells = () => {
  for (const el of document.querySelectorAll(`[${SHELL_ATTRIBUTE}]`)) el.remove();
};

/** Run `fn` on a clean page: no shell, no stored prefs. */
const fresh = (fn: () => Promise<void>) => async () => {
  removeShells();
  window.localStorage.clear();
  await fn();
  removeShells();
};

/** Let the shell render, load what it opened (`load` resolves a tick later), and render again. */
const settled = async (shell: Shell) => {
  for (let i = 0; i < 3; i++) {
    await shell.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return shell.shadowRoot as ShadowRoot;
};

const tabTitles = (root: ShadowRoot) =>
  [...root.querySelectorAll(".tab")].map((b) => b.textContent?.trim());

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

Deno.test("orderTabs sorts by order, then id — never by mount order", () => {
  const ids = (ts: Devtool[]) => orderTabs(ts).map((t) => t.id);
  assertEquals(ids([tab("q", 10), tab("s", 0)]), ["s", "q"]);
  assertEquals(ids([tab("s", 0), tab("q", 10)]), ["s", "q"]);
  assertEquals(ids([tab("b"), tab("a")]), ["a", "b"]);
});

Deno.test("activeTab is the preferred tab if mounted, else the first", () => {
  const ts = [tab("q", 10), tab("s", 0)];
  assertEquals(activeTab(ts, "q")?.id, "q");
  assertEquals(activeTab(ts, "gone")?.id, "s");
  assertEquals(activeTab(ts, null)?.id, "s");
  assertEquals(activeTab([], "q"), undefined);
});

Deno.test("parsePrefs keeps valid fields over the defaults", () => {
  assertEquals(parsePrefs(null), DEFAULT_PREFS);
  assertEquals(parsePrefs("not json"), DEFAULT_PREFS);
  assertEquals(parsePrefs("[1]"), DEFAULT_PREFS);
  assertEquals(parsePrefs('{"open":true,"tab":"q","height":500,"position":"top"}'), {
    open: true,
    tab: "q",
    height: 500,
    position: "top",
  });
  assertEquals(
    parsePrefs('{"open":"yes","height":-1,"position":"left"}', { ...DEFAULT_PREFS, open: true }),
    { ...DEFAULT_PREFS, open: true },
  );
});

Deno.test("clampHeight and isToggleKey", () => {
  assertEquals(clampHeight(50, 800), 120);
  assertEquals(clampHeight(2000, 800), 760);
  assertEquals(clampHeight(300.4, 800), 300);
  const key = { altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: "KeyD" };
  assert(isToggleKey(key));
  assert(!isToggleKey({ ...key, metaKey: true }));
  assert(!isToggleKey({ ...key, code: "KeyE" }));
});

// ---------------------------------------------------------------------------
// Bootstrap and tabs
// ---------------------------------------------------------------------------

Deno.test({
  name: "ensureDevtoolsShell creates one shell and finds it after",
  ...sanitize,
  fn: fresh(async () => {
    const a = ensureDevtoolsShell();
    const b = ensureDevtoolsShell();
    assertStrictEquals(a, b);
    assertEquals(document.querySelectorAll("katha-devtools-shell").length, 1);
    assert(a.hasAttribute(SHELL_ATTRIBUTE));
    // No tabs, nothing on screen.
    assertEquals((await settled(a)).querySelector(".trigger"), null);
  }),
});

Deno.test({
  name: "a shell the app placed is found by its data attribute; its attributes are defaults",
  ...sanitize,
  fn: fresh(async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<katha-devtools-shell ${SHELL_ATTRIBUTE} open position="top" button-position="top-left"></katha-devtools-shell>`,
    );
    const placed = document.querySelector("katha-devtools-shell") as Shell;
    mountDevtool(tab("a"));
    assertStrictEquals(ensureDevtoolsShell(), placed);
    const root = await settled(placed);
    assert(root.querySelector(".dock.top"), "open, docked at the top");

    // Stored prefs win over the attributes.
    placed.remove();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: false }));
    document.body.append(placed);
    const again = await settled(placed);
    assert(again.querySelector(".trigger.top-left"));
  }),
});

Deno.test({
  name: "tabs show in the same order, with the same tab active, whatever the mount order",
  ...sanitize,
  fn: fresh(async () => {
    const render = async (order: TestTab[]) => {
      removeShells();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: true, tab: "q" }));
      const offs = order.map((t) => mountDevtool(t));
      const shell = ensureDevtoolsShell();
      const root = await settled(shell);
      const result = {
        ids: shell.tabIds,
        titles: tabTitles(root),
        slotted: order.filter((t) => t.element.slot === "active").map((t) => t.id),
        active: order.filter((t) => t.element.hasAttribute("active")).map((t) => t.id),
      };
      for (const off of offs) off();
      return result;
    };
    const forwards = await render([tab("s", 0), tab("q", 10)]);
    const backwards = await render([tab("q", 10), tab("s", 0)]);
    assertEquals(forwards, backwards);
    assertEquals(forwards, { ids: ["s", "q"], titles: ["S", "Q"], slotted: ["q"], active: ["q"] });
  }),
});

Deno.test({
  name: "a remembered tab that mounts late becomes active when it arrives",
  ...sanitize,
  fn: fresh(async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: true, tab: "q" }));
    const s = tab("s", 0);
    const q = tab("q", 10);
    mountDevtool(s);
    const shell = ensureDevtoolsShell();
    await settled(shell);
    assert(s.element.hasAttribute("active"), "the only tab shows meanwhile");
    mountDevtool(q);
    await settled(shell);
    assert(q.element.hasAttribute("active") && !s.element.hasAttribute("active"));
    assertEquals(s.element.slot, "", "the inactive tab is unslotted, so unrendered");
  }),
});

Deno.test({
  name: "a devtool loads once, the first time its tab opens; a failed load says so",
  ...sanitize,
  fn: fresh(async () => {
    const s = tab("s", 0);
    const q = tab("q", 10);
    mountDevtool(s);
    mountDevtool(q);
    const shell = ensureDevtoolsShell();
    await settled(shell);
    assertEquals([s.loads, q.loads], [0, 0], "closed: nothing loads");

    shell.open = true;
    await settled(shell);
    assertEquals([s.loads, q.loads], [1, 0], "open: only the tab on screen");
    shell.select("q");
    shell.select("s");
    shell.open = false;
    shell.open = true;
    await settled(shell);
    assertEquals([s.loads, q.loads], [1, 1], "each loads once");

    const broken: Devtool = {
      id: "broken",
      title: "Broken",
      order: 20,
      load: () => Promise.reject(new Error("no chunk")),
    };
    const error = console.error;
    console.error = () => {};
    try {
      mountDevtool(broken);
      shell.select("broken");
      const root = await settled(shell);
      assertEquals(
        root.querySelector(".placeholder")?.textContent,
        "Couldn't load Broken: no chunk",
      );
    } finally {
      console.error = error;
    }
  }),
});

Deno.test({
  name: "the shell's store holds the tab on screen: debugging it rewinds the switch",
  ...sanitize,
  fn: fresh(() =>
    Effect.gen(function* () {
      const debuggerForShell = makeDebugger();
      const { handle, instrument } = debuggerForShell;
      const shell = ensureDevtoolsShell();
      shell.instrument = instrument;
      const [s, q] = [tab("s", 0), tab("q", 10)];
      mountDevtool(s);
      mountDevtool(q);
      shell.select("q");
      yield* settle(() => q.element.hasAttribute("active"));
      shell.select("s");
      yield* settle(() => s.element.hasAttribute("active"));
      yield* settle(() => handle.getState().steps.length === 2);
      assertEquals(handle.getState().states, [{ tab: "q" }, { tab: "s" }]);

      handle.dispatch({ id: "debugger/stepped", data: { by: -1 } });
      yield* settle(() => q.element.hasAttribute("active"));
      const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}").tab;
      assertEquals(stored(), "s", "travelling isn't a choice: it doesn't persist");
      // Closing is not the store's business, so it adds no step.
      shell.open = false;
      yield* Effect.promise(() => settled(shell));
      yield* Effect.sleep(50);
      assertEquals(handle.getState().steps.length, 2);
    }).pipe(Effect.runPromise),
  ),
});

Deno.test({
  name: "one tool alone: a single tab, a trigger that opens it, prefs that persist",
  ...sanitize,
  fn: fresh(async () => {
    const only = tab("q");
    mountDevtool(only);
    const shell = ensureDevtoolsShell();
    let root = await settled(shell);
    assert(root.querySelector(".trigger.bottom-right"));
    assert(!only.element.hasAttribute("active"), "closed: not on screen");

    (root.querySelector(".trigger") as HTMLElement).click();
    root = await settled(shell);
    assert(root.querySelector(".dock.bottom"));
    assert(root.querySelector(".tabs.single"));
    assertEquals(tabTitles(root), ["Q"]);
    assertEquals(
      root.querySelector(".bar .title")?.textContent,
      "katha devtools",
      "the shell's wordmark",
    );
    assert(only.element.hasAttribute("active"));
    assertEquals(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}").open, true);

    // Flip the dock to the top; a new page load (a fresh element) keeps it.
    (root.querySelector('[title="Dock to the top"]') as HTMLElement).click();
    shell.remove();
    const reloaded = ensureDevtoolsShell();
    assert(reloaded !== shell);
    reloaded.mount(only);
    assert((await settled(reloaded)).querySelector(".dock.top"));

    ((reloaded.shadowRoot as ShadowRoot).querySelector(".close") as HTMLElement).click();
    root = await settled(reloaded);
    assert(root.querySelector(".trigger"));
    assert(!only.element.hasAttribute("active"));
  }),
});

Deno.test({
  name: "Alt+Shift+D toggles the shell; unmounting the last tab hides it",
  ...sanitize,
  fn: fresh(async () => {
    const t = tab("a");
    const off = mountDevtool(t);
    const shell = ensureDevtoolsShell();
    const press = () =>
      window.dispatchEvent(
        new win.KeyboardEvent("keydown", {
          altKey: true,
          shiftKey: true,
          code: "KeyD",
        }) as unknown as Event,
      );
    press();
    assert(shell.open);
    press();
    assert(!shell.open);

    off();
    off(); // idempotent
    assertEquals(t.element.parentNode, null, "the element leaves the shell");
    const root = await settled(shell);
    assertEquals(root.querySelector(".trigger"), null);
    press();
    assert(!shell.open, "no tabs, no toggle");
  }),
});

Deno.test({
  name: "a second copy of katha finds the same shell",
  ...sanitize,
  fn: fresh(async () => {
    // A computed specifier: loaded at run time as a module of its own, and
    // kept out of type checking, where its global declarations would clash.
    const specifier = "../../src/devtools-shell.ts?copy=2";
    const copy: {
      KathaDevtoolsShell: unknown;
      ensureDevtoolsShell: () => HTMLElement;
      mountDevtool: (tool: Devtool) => () => void;
    } = await import(specifier);
    assert(copy.KathaDevtoolsShell !== shellModule.KathaDevtoolsShell, "really a second copy");
    mountDevtool(tab("s", 0));
    copy.mountDevtool(tab("q", 10));
    assertStrictEquals(copy.ensureDevtoolsShell(), ensureDevtoolsShell());
    assertEquals(ensureDevtoolsShell().tabIds, ["s", "q"]);
  }),
});

// ---------------------------------------------------------------------------
// The real tools
// ---------------------------------------------------------------------------

const { makeQueryInspector } = await import("../../src/query-inspector.ts");

const queryStore: StoreHandle<{ queries: QueriesState }, QueriesAction> = {
  dispatch: () => {},
  put: () => {},
  subscribe: () => () => {},
  getState: () => ({ queries: initialQueriesState }),
};

Deno.test({
  name: "the debugger and query inspector share one shell, in either load order",
  ...sanitize,
  fn: fresh(() =>
    Effect.gen(function* () {
      const devtools = makeDebugger();
      for (const order of [0, 1]) {
        removeShells();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: true }));
        const mounts = [
          () => mountDevtool(devtools),
          () => mountDevtool(makeQueryInspector({ store: queryStore })),
        ];
        const offs = (order === 0 ? mounts : [...mounts].reverse()).map((m) => m());
        const shell = ensureDevtoolsShell();
        const root = yield* Effect.promise(() => settled(shell));
        yield* settle(() => shell.querySelector("katha-debugger") !== null);
        assertEquals(shell.tabIds, ["katha-debugger", "katha-query-inspector"]);
        assertEquals(tabTitles(root), ["Debugger", "Query inspector"]);
        const content = shell.querySelector("katha-debugger")?.shadowRoot?.textContent ?? "";
        assert(!content.includes("katha devtools"), "the wordmark shows once, in the shell");
        const store = shell.querySelector<DebuggerTab>("katha-debugger");
        assert(store?.active, "the debugger shows first");
        assertEquals(
          shell.querySelector("katha-query-inspector"),
          null,
          "the query inspector loads when its tab first opens",
        );

        (root.querySelectorAll(".tab")[1] as HTMLElement).click();
        yield* settle(() => {
          const query = shell.querySelector<QueryTab>("katha-query-inspector");
          return query?.active === true && !store?.active;
        });
        for (const off of offs) off();
      }
    }).pipe(Effect.runPromise),
  ),
});

Deno.test({
  name: "either tool alone mounts a single tab",
  ...sanitize,
  fn: fresh(async () => {
    const off = mountDevtool(makeQueryInspector({ store: queryStore }));
    assertEquals(ensureDevtoolsShell().tabIds, ["katha-query-inspector"]);
    off();
    const devtools = makeDebugger();
    mountDevtool(devtools);
    assertEquals(ensureDevtoolsShell().tabIds, ["katha-debugger"]);
  }),
});
