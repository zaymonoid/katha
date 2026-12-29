/// <reference lib="deno.ns" />

/**
 * Integration tests for the Lit `fromStore` controller.
 *
 * Uses happy-dom for a minimal DOM and real LitElement hosts, so the
 * controller is driven through Lit's own update cycle.
 */

import { Window } from "happy-dom";

// Set up a minimal DOM before Lit loads — it reads these globals at import time.
const win = new Window();
Object.assign(globalThis, {
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  customElements: win.customElements,
});

import { assertEquals, assertStrictEquals } from "@std/assert";
import { Arbitrary, Effect, Schema } from "effect";
import { deepEqual } from "fast-equals";

const { html, LitElement } = await import("lit");
const { fromStore } = await import("../src/lit.ts");

import { makeStore } from "../src/makeStore.ts";
import {
  checkSelectorModel,
  dispatchAndSettle,
  type Generated,
  KeyStep,
  keyOf,
  makePairStore,
  type PairKey,
  selectorOf,
  selectorRunFields,
  selectorViolation,
  settle,
  shapeHandle,
  shownN,
  WriteStep,
  writeOf,
} from "./test-helpers.ts";

// Lit and happy-dom manage their own timers; disable Deno's leak detection.
const sanitize = { sanitizeResources: false, sanitizeOps: false };

type Users = { users: Record<string, { name: string }> };
type Rename = { id: "rename"; key: string; name: string };
const reduceUsers = (s: Users, a: Rename): Users => ({
  users: { ...s.users, [a.key]: { name: a.name } },
});

const makeUsersStore = makeStore<Users, Rename, never>({
  initialState: { users: { a: { name: "Ada" }, b: { name: "Bob" } } },
  reduce: reduceUsers,
  process: () => Effect.void,
});

let tagCount = 0;
const mount = <E extends HTMLElement>(ctor: CustomElementConstructor): E => {
  const tag = `user-card-${tagCount++}`;
  customElements.define(tag, ctor);
  const el = document.createElement(tag) as unknown as E;
  document.body.appendChild(el);
  return el;
};

const text = (el: HTMLElement) => el.shadowRoot?.textContent?.trim();

Deno.test({
  name: "fromStore re-renders when the selected slice changes",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const store = yield* makeUsersStore;
      class Card extends LitElement {
        user = fromStore(this, store.handle, (s) => s.users.a);
        override render() {
          return html`${this.user.value.name}`;
        }
      }
      const el = mount<Card>(Card);
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(text(el), "Ada");

      store.handle.dispatch({ id: "rename", key: "a", name: "Ava" });
      yield* settle(() => store.handle.getState().users.a.name === "Ava");
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(text(el), "Ava");
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "fromStore keeps the value reference when the selection is deep-equal",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const store = yield* makeUsersStore;
      class Card extends LitElement {
        user = fromStore(this, store.handle, (s) => ({ ...s.users.a }));
        override render() {
          return html`${this.user.value.name}`;
        }
      }
      const el = mount<Card>(Card);
      yield* Effect.promise(() => el.updateComplete);
      const before = el.user.value;

      store.handle.dispatch({ id: "rename", key: "b", name: "Bea" });
      yield* settle(() => store.handle.getState().users.b.name === "Bea");
      el.requestUpdate();
      yield* Effect.promise(() => el.updateComplete);
      assertStrictEquals(el.user.value, before);
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "fromStore re-selects when a host property the selector reads changes",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const store = yield* makeUsersStore;
      class Card extends LitElement {
        static override properties = { userId: {} };
        declare userId: string;
        user = fromStore(this, store.handle, (s) => s.users[this.userId]);
        constructor() {
          super();
          this.userId = "a";
        }
        override render() {
          return html`${this.user.value.name}`;
        }
      }
      const el = mount<Card>(Card);
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(text(el), "Ada");

      // No store change — only the property the selector closes over.
      el.userId = "b";
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(text(el), "Bob");
      assertEquals(el.user.value, { name: "Bob" });
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "fromStore value is fresh in willUpdate, not only in render",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const store = yield* makeUsersStore;
      const seen: string[] = [];
      class Card extends LitElement {
        static override properties = { userId: {} };
        declare userId: string;
        user = fromStore(this, store.handle, (s) => s.users[this.userId]);
        constructor() {
          super();
          this.userId = "a";
        }
        // Lit runs willUpdate before the controllers' hostUpdate.
        override willUpdate() {
          seen.push(this.user.value.name);
        }
        override render() {
          return html`${this.user.value.name}`;
        }
      }
      const el = mount<Card>(Card);
      yield* Effect.promise(() => el.updateComplete);

      el.userId = "b";
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(seen, ["Ada", "Bob"]);
    }).pipe(Effect.scoped, Effect.runPromise),
});

Deno.test({
  name: "fromStore does not run the selector before the host's properties are set",
  ...sanitize,
  fn: () =>
    Effect.gen(function* () {
      const store = yield* makeUsersStore;
      class Card extends LitElement {
        static override properties = { userId: {} };
        declare userId: string;
        // Throws if run during construction: the field initialiser runs
        // before the constructor body sets userId.
        name = fromStore(this, store.handle, (s) => s.users[this.userId].name);
        constructor() {
          super();
          this.userId = "a";
        }
        override render() {
          return html`${this.name.value}`;
        }
      }
      const el = mount<Card>(Card);
      yield* Effect.promise(() => el.updateComplete);
      assertEquals(text(el), "Ada");
    }).pipe(Effect.scoped, Effect.runPromise),
});

// Model-based property test (see the selector model in test-helpers.ts).
// Found from scratch, each shrunk to a few steps:
// - ["bumpA", "keyB"]: switching the key alone showed the old key's value.
// - readers "before", ["bumpA"]: a store listener that read value ahead of the
//   component's own hid the change from it, so it never re-rendered.
//
// The component may read value in willUpdate and updated as well as render;
// every read during an update must be fresh. readOutside reads value from
// outside any update; readInListener registers a store listener that does.
const LitStep = Schema.Union([
  WriteStep,
  KeyStep,
  Schema.Literals(["disconnect", "reconnect", "readOutside", "readInListener"]),
]);

const LitRun = Arbitrary.all({
  ...selectorRunFields(LitStep),
  reads: Arbitrary.schema(Schema.Struct({ willUpdate: Schema.Boolean, updated: Schema.Boolean })),
  // Other store subscribers that read value: registered before the component
  // subscribes (so they run first), after it, or none.
  readers: Arbitrary.schema(Schema.Literals(["none", "before", "after"])),
});

let litTag = 0;

const runLit = ({ shape, selector, reads, readers, steps }: Generated<typeof LitRun>) =>
  Effect.gen(function* () {
    const store = yield* makePairStore;
    const handle = shapeHandle(store.handle, shape);
    let stale: string | undefined;
    class Card extends LitElement {
      static override properties = { k: {} };
      declare k: PairKey;
      slice = fromStore(
        this,
        handle,
        selectorOf(selector, () => this.k),
      );
      constructor() {
        super();
        this.k = "a";
      }
      private checkFresh(site: string) {
        const fresh = selectorOf(selector, () => this.k)(handle.getState());
        const seen = this.slice.value;
        if (stale === undefined && !deepEqual(seen, fresh)) {
          stale = `${site} read ${JSON.stringify(seen)}, state has ${JSON.stringify(fresh)}`;
        }
      }
      override willUpdate() {
        if (reads.willUpdate) this.checkFresh("willUpdate");
      }
      override render() {
        return html`${this.k}=${shownN(this.slice.value)}`;
      }
      override updated() {
        if (reads.updated) this.checkFresh("updated");
      }
    }
    const tag = `property-card-${litTag++}`;
    customElements.define(tag, Card);
    const el = document.createElement(tag) as unknown as Card;
    const addReader = () => handle.subscribe(() => void el.slice.value);
    if (readers === "before") addReader();
    document.body.appendChild(el);
    if (readers === "after") addReader();
    yield* Effect.promise(() => el.updateComplete);

    let connected = true;
    let prev: unknown = el.slice.value;
    for (const step of steps) {
      const write = writeOf(step);
      if (write) yield* dispatchAndSettle(handle, write);
      else if (step === "keyA" || step === "keyB") el.k = keyOf(step);
      else if (step === "disconnect" && connected) {
        el.remove();
        connected = false;
        // Unobserved from here: the key may switch away and back, so a new
        // reference on reconnect is legitimate. Don't read value to track it —
        // a read is itself a step.
        prev = undefined;
      } else if (step === "reconnect" && !connected) {
        document.body.appendChild(el);
        connected = true;
      } else if (step === "readOutside") {
        void el.slice.value;
      } else if (step === "readInListener") {
        addReader();
      }
      if (!connected) continue;

      yield* Effect.promise(() => el.updateComplete);
      if (stale !== undefined) return `after ${step}: ${stale}`;
      const shown = el.shadowRoot?.textContent?.trim();
      const v = selectorViolation(step, shown, el.k, handle.getState()[el.k], prev, el.slice.value);
      if (v !== undefined) return v;
      prev = el.slice.value;
    }
    el.remove();
    return undefined;
  }).pipe(Effect.scoped);

Deno.test({
  name: "fromStore: always shows the current key's selection, fresh and stable",
  ...sanitize,
  fn: () => checkSelectorModel(LitRun, runLit).pipe(Effect.runPromise),
});
