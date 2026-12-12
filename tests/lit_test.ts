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
import { Effect, Schema } from "effect";

const { html, LitElement } = await import("lit");
const { fromStore } = await import("../src/lit.ts");

import { makeStore } from "../src/makeStore.ts";
import {
  checkSelectorModel,
  KeyStep,
  keyOf,
  makePairStore,
  type PairKey,
  putAndSettle,
  selectorViolation,
  settle,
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

      store.handle.put({ id: "rename", key: "a", name: "Ava" });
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

      store.handle.put({ id: "rename", key: "b", name: "Bea" });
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
// Found the host-property bug from scratch, shrunk to ["bumpA", "keyB"]:
// switching the key alone showed the old key's value.
const LitStep = Schema.Union([WriteStep, KeyStep, Schema.Literals(["disconnect", "reconnect"])]);

let litTag = 0;

const runLit = (steps: readonly (typeof LitStep.Type)[]) =>
  Effect.gen(function* () {
    const store = yield* makePairStore;
    const handle = store.handle;
    class Card extends LitElement {
      static override properties = { k: {} };
      declare k: PairKey;
      slice = fromStore(this, handle, (s) => s[this.k]);
      constructor() {
        super();
        this.k = "a";
      }
      override render() {
        return html`${this.k}=${this.slice.value?.n}`;
      }
    }
    const tag = `property-card-${litTag++}`;
    customElements.define(tag, Card);
    const el = document.createElement(tag) as unknown as Card;
    document.body.appendChild(el);
    yield* Effect.promise(() => el.updateComplete);

    let connected = true;
    let prev = el.slice.value;
    for (const step of steps) {
      const write = writeOf(step);
      if (write) yield* putAndSettle(handle, write);
      else if (step === "keyA" || step === "keyB") el.k = keyOf(step);
      else if (step === "disconnect" && connected) {
        el.remove();
        connected = false;
      } else if (step === "reconnect" && !connected) {
        document.body.appendChild(el);
        connected = true;
      }
      if (!connected) continue;

      yield* Effect.promise(() => el.updateComplete);
      const shown = el.shadowRoot?.textContent?.trim();
      const v = selectorViolation(step, shown, el.k, handle.getState()[el.k], prev, el.slice.value);
      if (v !== undefined) return v;
      prev = el.slice.value;
    }
    el.remove();
    return undefined;
  }).pipe(Effect.scoped);

Deno.test({
  name: "fromStore: always shows the current key's slice, stable when deep-equal",
  ...sanitize,
  fn: () => checkSelectorModel(LitStep, runLit).pipe(Effect.runPromise),
});
