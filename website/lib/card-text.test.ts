import { expect, test } from "vitest";
import { isTerm } from "./card-text";

test.each([
  ["store handle", "Store handle"],
  ["the root process", "Root process"],
  ["an action", "Action"],
  ["interrupts", "Interrupt"],
  ["interrupted", "Interrupt"],
  [" watcher ", "Watcher"],
])("%s is the term %s", (text, term) => expect(isTerm(text, term)).toBe(true));

test.each([
  ["store", "Store handle"],
  ["store handle", "Store"],
  ["restore", "Store"],
  ["another store", "Store"],
])("%s is not the term %s", (text, term) => expect(isTerm(text, term)).toBe(false));
