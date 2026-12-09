import { describe, expect, test } from "bun:test";
import { oneLineField } from "./one-line.js";

describe("oneLineField", () => {
  test("Enter submits the form with its first submit button and adds no line", () => {
    const form = document.createElement("form");
    const field = oneLineField("x");
    const ok = document.createElement("button");
    ok.type = "submit";
    ok.value = "ok";
    form.append(field, ok);
    document.body.append(form);
    let submitter: unknown = null;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitter = e.submitter;
    });
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    field.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(submitter).toBe(ok);
    form.remove();
  });

  test("a line break pasted in becomes a space", () => {
    const field = oneLineField("x");
    field.value = "Buy\r\npaint\nnow";
    field.dispatchEvent(new Event("input"));
    expect(field.value).toBe("Buy paint now");
  });
});
