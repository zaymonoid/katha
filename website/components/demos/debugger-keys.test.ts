import { expect, test } from "vitest";
import { actionOfKey } from "./debugger-keys";

const press = (key: string, modifiers = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...modifiers,
});

test("the arrow keys step through the history", () => {
  expect(actionOfKey(press("ArrowLeft"), false)).toEqual({
    id: "debugger/stepped",
    data: { by: -1 },
  });
  expect(actionOfKey(press("ArrowRight"), true)).toEqual({
    id: "debugger/stepped",
    data: { by: 1 },
  });
});

test("Escape goes live only while travelling", () => {
  expect(actionOfKey(press("Escape"), true)).toEqual({ id: "debugger/live" });
  expect(actionOfKey(press("Escape"), false)).toBeNull();
});

test("other keys and the browser's own shortcuts belong to the page", () => {
  expect(actionOfKey(press("ArrowDown"), true)).toBeNull();
  for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
    expect(actionOfKey(press("ArrowLeft", { [modifier]: true }), true)).toBeNull();
  }
});
