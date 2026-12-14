/**
 * Small modal questions: a name to type, a yes or no, a list of problems. One `<dialog>` built
 * for each question and removed once it is answered; Esc or Cancel answers "no".
 */
import { oneLineField } from "./one-line.js";

interface Built {
  dialog: HTMLDialogElement;
  form: HTMLFormElement;
  body: HTMLElement;
  confirm: HTMLButtonElement;
}

function build(title: string, confirmLabel: string, cancel: boolean, danger = false): Built {
  const dialog = document.createElement("dialog");
  dialog.className = "ui-dialog";
  const form = document.createElement("form");
  form.method = "dialog";
  const heading = document.createElement("h2");
  heading.className = "ui-dialog-title";
  heading.id = `dialog-${Math.random().toString(36).slice(2)}`;
  heading.textContent = title;
  dialog.setAttribute("aria-labelledby", heading.id);
  const body = document.createElement("div");
  body.className = "ui-dialog-body";
  const actions = document.createElement("div");
  actions.className = "ui-dialog-actions";
  const confirm = document.createElement("button");
  confirm.type = "submit";
  confirm.value = "ok";
  confirm.className = `ui-btn ${danger ? "ui-btn--danger" : "ui-btn--primary"}`;
  confirm.textContent = confirmLabel;
  if (cancel) {
    const no = document.createElement("button");
    // Not a submit button: Enter in a field submits with the first one, which must be the answer.
    no.type = "button";
    no.addEventListener("click", () => dialog.close(""));
    no.className = "ui-btn";
    no.textContent = "Cancel";
    actions.append(no);
  }
  actions.append(confirm);
  form.append(heading, body, actions);
  dialog.append(form);
  document.body.append(dialog);
  return { dialog, form, body, confirm };
}

/** Shows the dialog and resolves with how it was closed ("ok", or "" for Esc and Cancel). */
function ask(dialog: HTMLDialogElement, focus: HTMLElement): Promise<string> {
  dialog.returnValue = "";
  const back = document.activeElement as HTMLElement | null;
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      dialog.remove();
      back?.focus?.();
      resolve(dialog.returnValue === "ok" ? "ok" : "");
    });
    dialog.showModal();
    focus.focus();
    if (focus instanceof HTMLTextAreaElement) focus.select();
  });
}

export interface TextQuestion {
  title: string;
  label: string;
  value: string;
  confirm: string;
  /** What is wrong with the text, or null when it can be used. */
  check: (text: string) => string | null;
}

/** Asks for a line of text; resolves with it trimmed, or null when cancelled. */
export async function askText(q: TextQuestion): Promise<string | null> {
  const { dialog, form, body } = build(q.title, q.confirm, true);
  const label = document.createElement("label");
  label.className = "ui-dialog-field";
  const span = document.createElement("span");
  span.textContent = q.label;
  const input = oneLineField("ui-input");
  input.value = q.value;
  input.enterKeyHint = "done";
  const problem = document.createElement("p");
  problem.className = "ui-dialog-problem";
  problem.id = `${dialog.getAttribute("aria-labelledby")}-problem`;
  input.setAttribute("aria-describedby", problem.id);
  label.append(span, input);
  body.append(label, problem);
  const validate = () => {
    const wrong = q.check(input.value.trim());
    problem.textContent = wrong ?? "";
    input.setAttribute("aria-invalid", String(wrong !== null));
    return wrong === null;
  };
  input.addEventListener("input", () => {
    if (problem.textContent) validate();
  });
  form.addEventListener("submit", (e) => {
    if ((e.submitter as HTMLButtonElement | null)?.value === "ok" && !validate()) {
      e.preventDefault();
      input.focus();
    }
  });
  const how = await ask(dialog, input);
  return how === "ok" ? input.value.trim() : null;
}

/** Asks before something that cannot be undone; resolves true to go ahead. */
export async function confirmAction(title: string, message: string, confirm: string) {
  const { dialog, body, confirm: yes } = build(title, confirm, true, true);
  const p = document.createElement("p");
  p.textContent = message;
  body.append(p);
  return (await ask(dialog, yes)) === "ok";
}

/** Says what went wrong, one problem a line when there are several. */
export async function showProblems(title: string, intro: string, problems: readonly string[] = []) {
  const { dialog, body, confirm } = build(title, "OK", false);
  const p = document.createElement("p");
  p.textContent = intro;
  const list = document.createElement("ul");
  list.className = "ui-dialog-problems";
  for (const problem of problems) {
    const li = document.createElement("li");
    li.textContent = problem;
    list.append(li);
  }
  body.append(p);
  if (problems.length) body.append(list);
  await ask(dialog, confirm);
}
