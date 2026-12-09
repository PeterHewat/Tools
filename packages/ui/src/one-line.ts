/**
 * Text fields of one line are textareas, not `<input>`s: over an `<input>` a phone's
 * keyboard adds a bar of saved passwords, cards and addresses, which no attribute turns off and
 * which only takes room from the list. A textarea gets no such bar.
 *
 * This makes one behave as a line: Enter adds no line break but submits its form as an `<input>`
 * would (with the form's first submit button), and a line break pasted in becomes a space.
 */

/**
 * Whether a key event belongs to an input method's composition (a phone keyboard, CJK, accents):
 * Enter or Backspace is the composition's, not a command.
 */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;

export function bindOneLine(field: HTMLTextAreaElement): HTMLTextAreaElement {
  field.rows = 1;
  field.wrap = "off";
  field.autocomplete = "off";
  field.classList.add("ui-one-line");
  field.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || composing(e)) return;
    e.preventDefault();
    const form = field.form;
    if (!form) return;
    const first = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    form.requestSubmit(first ?? undefined);
  });
  field.addEventListener("input", () => {
    if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/[\r\n]+/g, " ");
  });
  return field;
}

/** A new one-line field. */
export const oneLineField = (className: string): HTMLTextAreaElement => {
  const field = document.createElement("textarea");
  field.className = className;
  return bindOneLine(field);
};
