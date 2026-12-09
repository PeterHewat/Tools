import { expect, test } from "bun:test";
import { isNewNoteKey } from "./keys.js";

const k = (
  key: string,
  o: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...o,
});

test("Ctrl-Alt-N off Mac", () => {
  expect(isNewNoteKey(k("n", { ctrlKey: true, altKey: true }), false)).toBe(true);
  expect(isNewNoteKey(k("N", { ctrlKey: true, altKey: true, shiftKey: true }), false)).toBe(true);
});
test("AltGr ń is not caught", () => {
  expect(isNewNoteKey(k("ń", { ctrlKey: true, altKey: true }), false)).toBe(false);
});
test("needs both modifiers", () => {
  expect(isNewNoteKey(k("n", { ctrlKey: true }), false)).toBe(false);
  expect(isNewNoteKey(k("n", { altKey: true }), false)).toBe(false);
});
test("Mac uses meta", () => {
  expect(isNewNoteKey(k("n", { metaKey: true, altKey: true }), true)).toBe(true);
  expect(isNewNoteKey(k("n", { ctrlKey: true, altKey: true }), true)).toBe(false);
  expect(isNewNoteKey(k("n", { metaKey: true, altKey: true }), false)).toBe(false);
});

test("Mac accepts the physical N key when Option composes another character", () => {
  expect(isNewNoteKey(k("˜", { metaKey: true, altKey: true, code: "KeyN" } as never), true)).toBe(
    true
  );
  expect(isNewNoteKey(k("˜", { metaKey: true, altKey: true }), true)).toBe(false);
});
test("off Mac the code is ignored", () => {
  expect(isNewNoteKey(k("ń", { ctrlKey: true, altKey: true, code: "KeyN" } as never), false)).toBe(
    false
  );
});
