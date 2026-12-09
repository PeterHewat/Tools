import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { askText, confirmAction, showProblems } from "./dialogs.js";

const proto = HTMLDialogElement.prototype;
const original = { showModal: proto.showModal, close: proto.close };

beforeEach(() => {
  // happy-dom has no modal behaviour to speak of: a dialog is open or not, and closing fires "close".
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement, value?: string) {
    if (value !== undefined) this.returnValue = value;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(() => {
  proto.showModal = original.showModal;
  proto.close = original.close;
  document.body.replaceChildren();
});

const dialog = () => document.querySelector<HTMLDialogElement>("dialog.ui-dialog")!;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("askText", () => {
  const question = {
    title: "Rename",
    label: "Name",
    value: "Old",
    confirm: "Rename",
    check: (text: string) => (text === "" ? "Give it a name." : null),
  };

  test("builds a dialog whose field is a one-line textarea", async () => {
    const answer = askText(question);
    const field = dialog().querySelector<HTMLTextAreaElement>(
      ".ui-dialog-field > textarea.ui-input.ui-one-line"
    );
    expect(field?.value).toBe("Old");
    expect(dialog().querySelector(".ui-dialog-title")?.textContent).toBe("Rename");
    dialog().close("");
    expect(await answer).toBeNull();
    expect(document.querySelector("dialog")).toBeNull();
  });

  test("an invalid value is refused, marked and explained", async () => {
    const answer = askText(question);
    const field = dialog().querySelector<HTMLTextAreaElement>("textarea")!;
    field.value = "  ";
    const ok = dialog().querySelector<HTMLButtonElement>('button[value="ok"]')!;
    const submit = new SubmitEvent("submit", { cancelable: true, submitter: ok });
    dialog().querySelector("form")!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(dialog().querySelector(".ui-dialog-problem")?.textContent).toBe("Give it a name.");
    expect(field.getAttribute("aria-describedby")).toBe(
      dialog().querySelector(".ui-dialog-problem")?.id ?? ""
    );
    dialog().close("");
    await answer;
  });

  test("a valid value comes back trimmed", async () => {
    const answer = askText(question);
    dialog().querySelector<HTMLTextAreaElement>("textarea")!.value = "  New  ";
    dialog().close("ok");
    expect(await answer).toBe("New");
  });
});

describe("confirmAction", () => {
  test("the confirm button is the danger one, and Cancel answers no", async () => {
    const answer = confirmAction("Delete", "Sure?", "Delete");
    const yes = dialog().querySelector<HTMLButtonElement>('button[value="ok"]')!;
    expect(yes.className).toBe("ui-btn ui-btn--danger");
    expect(dialog().querySelector(".ui-dialog-body p")?.textContent).toBe("Sure?");
    dialog().querySelector<HTMLButtonElement>('button[type="button"]')!.click();
    expect(await answer).toBe(false);
  });

  test("confirming answers yes", async () => {
    const answer = confirmAction("Delete", "Sure?", "Delete");
    dialog().close("ok");
    expect(await answer).toBe(true);
  });
});

describe("showProblems", () => {
  test("lists each problem and has no Cancel", async () => {
    const done = showProblems("Import", "Could not read:", ["one", "two"]);
    const items = [...dialog().querySelectorAll(".ui-dialog-problems li")].map(
      (li) => li.textContent
    );
    expect(items).toEqual(["one", "two"]);
    expect(dialog().querySelectorAll("button")).toHaveLength(1);
    dialog().close("ok");
    await done;
    await tick();
  });
});
