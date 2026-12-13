import { afterEach, expect, test } from "bun:test";
import { dropUndo, showUndo } from "./undo-bar.js";

const bar = () => document.querySelector<HTMLElement>(".ui-undo");
const buttons = () => [...bar()!.querySelectorAll("button")];
const ctrlZ = () =>
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })
  );

afterEach(dropUndo);

test("Undo runs once and takes the bar away; Dismiss only takes it away", () => {
  let undone = 0;
  showUndo("Removed Alex", () => undone++);
  expect(bar()!.textContent).toContain("Removed Alex");
  buttons()[0].click();
  expect([undone, bar()]).toEqual([1, null]);
  showUndo("Removed Sam", () => undone++);
  buttons()[1].click();
  expect([undone, bar()]).toEqual([1, null]);
});

test("one bar at a time: the next removal replaces the last", () => {
  const undone: string[] = [];
  showUndo("First", () => undone.push("first"));
  showUndo("Second", () => undone.push("second"));
  expect(document.querySelectorAll(".ui-undo")).toHaveLength(1);
  ctrlZ();
  ctrlZ();
  expect(undone).toEqual(["second"]);
});

test("Ctrl+Z is the field's again once something is typed, and Undo stays", () => {
  let undone = 0;
  showUndo("Cleared", () => undone++);
  document.body.dispatchEvent(new Event("input", { bubbles: true }));
  ctrlZ();
  expect(undone).toBe(0);
  buttons()[0].click();
  expect(undone).toBe(1);
});
