import {
  bindMenu,
  bindSwitch,
  bindToolHelp,
  byId,
  copyText,
  debounce,
  iconSvg,
  registerServiceWorker,
  setOn,
  setPressed,
} from "@tools/ui";
import {
  chosenSets,
  DEFAULT_SYMBOLS,
  lookAlikeSymbols,
  parseSymbols,
  type SetName,
} from "./lib/charsets.js";
import { roundDownBits, STRENGTH_LABELS, strengthLabel } from "./lib/entropy.js";
import {
  capitalises,
  generatePassphrase,
  passphraseEntropy,
  type Separator,
} from "./lib/passphrase.js";
import { generatePassword, generatePin, passwordEntropy, pinEntropy } from "./lib/password.js";
import { createSource } from "./lib/random.js";
import { rollDelays } from "./lib/roll.js";
import { spellChars, spellPassphrase } from "./lib/spell.js";
import { COUNTS, LIMITS, MODES, readPrefs, writePrefs, type Mode } from "./prefs.js";

// Theme switch and Help both: bindToolHelp binds the theme switch itself.
bindToolHelp("password");
registerServiceWorker();

const prefs = readPrefs();
const source = createSource();
const save = () => writePrefs(prefs);

/** One result: its text, and the same written out for Spell. */
interface Result {
  text: string;
  spelt: string[];
}
let results: Result[] = [];

// ---------- The word list, loaded the first time Passphrase is shown ----------

let words: readonly string[] | undefined;
let wordsState: "idle" | "loading" | "failed" = "idle";

function loadWords(): void {
  if (words || wordsState === "loading") return;
  wordsState = "loading";
  import("./lib/words.js").then(
    (module) => {
      words = module.WORDS;
      wordsState = "idle";
      if (prefs.mode === "passphrase") generate();
    },
    () => {
      wordsState = "failed";
      if (prefs.mode === "passphrase") generate();
    }
  );
}

// ---------- Strength ----------

const NOUNS: Record<Mode, [string, string]> = {
  password: ["password", "passwords"],
  passphrase: ["passphrase", "passphrases"],
  pin: ["PIN", "PINs"],
};

/** Bits of entropy of the current mode's generator; undefined when nothing can be drawn. */
function entropy(): number | undefined {
  switch (prefs.mode) {
    case "password": {
      const sets = chosenSets(prefs).map((s) => s.chars);
      return sets.length ? passwordEntropy(sets, prefs.length, prefs.eachSet) : undefined;
    }
    case "passphrase":
      return passphraseEntropy(prefs.words, prefs.number);
    case "pin":
      return pinEntropy(prefs.pinLength);
  }
}

const strengthShown = byId("strength-shown");
const strengthSaid = byId("strength-said");
const meter = byId("meter");
let strengthText = "";
/** A slider announces its strength once it settles, not at every step. */
const announceStrength = debounce(() => {
  strengthSaid.textContent = strengthText;
}, 500);

function showStrength(settle = false): void {
  const bits = entropy();
  if (bits === undefined) {
    strengthText = "";
    meter.dataset.strength = "";
    meter.style.setProperty("--fill", "0");
  } else {
    const shown = roundDownBits(bits);
    const level = strengthLabel(shown);
    strengthText = `${shown.toFixed(1)} bits, ${STRENGTH_LABELS[level]}`;
    meter.dataset.strength = level;
    meter.style.setProperty("--fill", String(Math.min(shown, 128) / 128));
  }
  strengthShown.textContent = strengthText;
  if (settle) announceStrength();
  else {
    announceStrength.cancel();
    strengthSaid.textContent = strengthText;
  }
}

// ---------- Results ----------

const list = byId<HTMLUListElement>("results");
const status = byId("results-status");
const message = byId("results-message");
const messageText = byId("results-message-text");
const retry = byId<HTMLButtonElement>("retry");

function showMessage(text: string | undefined, canRetry = false): void {
  message.hidden = text === undefined;
  messageText.textContent = text ?? "";
  retry.hidden = !canRetry;
}

/** A fresh set for the current mode and options; empty when nothing can be drawn (yet). */
function draw(): Result[] {
  const set = (one: () => Result) => Array.from({ length: prefs.count }, one);
  const plain = (text: string): Result => ({ text, spelt: spellChars(text) });
  if (prefs.mode === "pin") return set(() => plain(generatePin(prefs.pinLength, source)));
  if (prefs.mode === "password") {
    const sets = chosenSets(prefs).map((s) => s.chars);
    return sets.length
      ? set(() => plain(generatePassword(sets, prefs.length, prefs.eachSet, source)))
      : [];
  }
  const list = words;
  if (!list) return [];
  return set(() => {
    const drawn = generatePassphrase(list, prefs, source);
    return {
      text: drawn.join(prefs.separator),
      spelt: spellPassphrase(drawn, prefs.separator),
    };
  });
}

/** Draws and shows a fresh set of results, or says why there is none. */
function generate(): void {
  endRoll();
  results = draw();
  status.textContent = "";
  showMessage(undefined);
  if (prefs.mode === "password" && !results.length)
    showMessage("Choose at least one character set");
  else if (prefs.mode === "passphrase" && !words) {
    if (wordsState === "failed") showMessage("The word list could not be loaded.", true);
    else {
      showMessage("Loading word list…");
      loadWords();
    }
  }
  renderResults();
}

// ---------- The roll after Generate ----------

/** Ends the roll under way, if any, on the results it was going to stop at. */
let endRoll = (): void => {};

/**
 * Generate's flourish: other sets, drawn the same way, flash by in the rows, slow, then fast,
 * then slow again, and stop at the results. Only the text on show changes: `results` is the final
 * set from the start, so anything pressed meanwhile acts on it (see `settleOnPress`). Each row
 * keeps its final height throughout, since passphrases differ in length. `done` runs once the
 * roll has stopped by itself, at once when the system asks for reduced motion.
 */
function roll(done: () => void): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  const codes = [...list.querySelectorAll<HTMLElement>(".password-value")];
  const heights = codes.map((code) => code.getBoundingClientRect().height);
  codes.forEach((code, i) => (code.style.height = `${heights[i]}px`));
  list.dataset.rolling = "";
  // A hidden row's dots stay as they are.
  const show = (set: Result[]) =>
    codes.forEach((code, i) => {
      if (!hidden(code)) colourText(code, set[i].text);
    });
  const delays = rollDelays();
  let timer = 0;
  endRoll = () => {
    clearTimeout(timer);
    endRoll = () => {};
    show(results);
    for (const code of codes) code.style.height = "";
    delete list.dataset.rolling;
  };
  const step = (i: number) => {
    if (i === delays.length) {
      endRoll();
      return done();
    }
    show(draw());
    timer = window.setTimeout(step, delays[i], i + 1);
  };
  step(0);
}
// A press on a row stops the roll first, so Copy, Spell and a selection act on what is shown.
const settleOnPress = () => endRoll();
for (const type of ["pointerdown", "click"]) list.addEventListener(type, settleOnPress, true);

/** What a hidden result shows: always this many dots, so its length is not given away. */
const DOTS = "•".repeat(12);

const hidden = (code: HTMLElement) => code.dataset.hidden !== undefined;

/** Hides a row's result behind the dots, or shows it again. */
function showHidden(code: HTMLElement, text: string, hide: boolean): void {
  if (hide) {
    code.dataset.hidden = "";
    const dots = document.createElement("span");
    dots.setAttribute("aria-hidden", "true");
    dots.textContent = DOTS;
    const said = document.createElement("span");
    said.className = "password-sr";
    said.textContent = "Hidden";
    code.replaceChildren(dots, said);
  } else {
    delete code.dataset.hidden;
    colourText(code, text);
  }
}

/** Digits and symbols in their own colours, letters as they are. */
function colourText(code: HTMLElement, text: string): void {
  code.replaceChildren();
  if (!prefs.colour) {
    code.textContent = text;
    return;
  }
  let run = "";
  let runKind = "";
  const flush = () => {
    if (!run) return;
    if (runKind) {
      const span = document.createElement("span");
      span.className = runKind;
      span.textContent = run;
      code.append(span);
    } else code.append(run);
    run = "";
  };
  for (const c of text) {
    const kind = /[0-9]/.test(c) ? "password-digit" : /[a-zA-Z\s]/.test(c) ? "" : "password-symbol";
    if (kind !== runKind) {
      flush();
      runKind = kind;
    }
    run += c;
  }
  flush();
}

function renderResults(): void {
  list.replaceChildren(
    ...results.map((result, i) => {
      const item = document.createElement("li");
      item.className = "password-item";
      const code = document.createElement("code");
      code.className = "password-value";
      showHidden(code, result.text, prefs.hide);

      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "ui-btn ui-icon-btn";
      copy.setAttribute("aria-label", `Copy result ${i + 1}`);
      copy.title = "Copy";
      copy.append(iconSvg("copy"));

      const spell = document.createElement("button");
      spell.type = "button";
      spell.className = "ui-btn password-spell-button";
      spell.textContent = "Spell";
      spell.setAttribute("aria-expanded", "false");
      spell.setAttribute("aria-label", `Spell result ${i + 1}`);
      const spelt = document.createElement("ol");
      spelt.className = "password-spell";
      spelt.id = `spell-${i}`;
      spelt.hidden = true;
      spelt.setAttribute("aria-label", `Result ${i + 1}, spelt out`);
      spelt.append(
        ...result.spelt.map((name) => {
          const li = document.createElement("li");
          li.textContent = name;
          return li;
        })
      );
      spell.setAttribute("aria-controls", spelt.id);
      spell.disabled = prefs.hide;

      // With Hide results on: shows this row's result, or hides it again.
      const eye = document.createElement("button");
      eye.type = "button";
      eye.className = "ui-btn ui-icon-btn toggle";
      eye.setAttribute("aria-label", `Show result ${i + 1}`);
      eye.title = "Show";
      eye.append(iconSvg("eye"));
      setPressed(eye, false);
      eye.addEventListener("click", () => {
        const show = hidden(code);
        showHidden(code, result.text, !show);
        setPressed(eye, show);
        eye.title = show ? "Hide" : "Show";
        spell.disabled = !show;
        if (!show) {
          spell.setAttribute("aria-expanded", "false");
          spelt.hidden = true;
        }
      });

      const note = document.createElement("span");
      note.className = "password-row-message";
      note.setAttribute("role", "status");

      let clearing = 0;
      copy.addEventListener("click", async () => {
        const copied = await copyText(result.text, copy);
        // The dots are not the result: a hidden one is not selected for copying by hand.
        const selectable = !hidden(code);
        if (!copied && selectable) getSelection()?.selectAllChildren(code);
        // Cleared, then written a moment later, so a second copy is announced again.
        note.textContent = "";
        setTimeout(() => {
          note.dataset.error = String(!copied);
          // What went wrong stays to be read, so it takes its own line, off the text.
          (copied ? actions : item).append(note);
          note.textContent = copied
            ? "Copied"
            : selectable
              ? "Copy blocked: the text is selected."
              : "Copy blocked: show it to select it.";
        }, 50);
        // Over the text beside it, so it does not stay: as long as the button's own flash.
        clearTimeout(clearing);
        if (copied) clearing = window.setTimeout(() => (note.textContent = ""), 1000);
      });
      spell.addEventListener("click", () => {
        const open = spell.getAttribute("aria-expanded") !== "true";
        spell.setAttribute("aria-expanded", String(open));
        spelt.hidden = !open;
      });

      const actions = document.createElement("div");
      actions.className = "password-actions";
      if (prefs.hide) actions.append(eye);
      actions.append(copy, spell, note);
      item.append(code, actions, spelt);
      return item;
    })
  );
}

/** After an option changes: settings kept, strength shown, a fresh set drawn. */
function changed(settle = false): void {
  save();
  showStrength(settle);
  generate();
}

byId("generate").addEventListener("click", () => {
  // A word list that failed to load is tried again.
  if (wordsState === "failed") wordsState = "idle";
  generate();
  if (!results.length) return;
  const [one, many] = NOUNS[prefs.mode];
  const said = `${results.length} new ${results.length === 1 ? one : many}`;
  // Once the roll stops, and a moment after the clearing, so pressing again announces it again.
  roll(() => setTimeout(() => (status.textContent = said), 50));
});
retry.addEventListener("click", () => {
  wordsState = "idle";
  // Retry hides itself: focus goes to the button that draws again, not to the page.
  byId("generate").focus();
  generate();
});

// ---------- Mode ----------

const modeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")];
const modeSelect = byId<HTMLSelectElement>("mode-select");

function showMode(mode: Mode): void {
  prefs.mode = mode;
  // The page's styles show this mode's options (see the head of index.html).
  if (mode === "password") document.documentElement.removeAttribute("data-password-mode");
  else document.documentElement.setAttribute("data-password-mode", mode);
  for (const button of modeButtons) setPressed(button, button.dataset.mode === mode);
  modeSelect.value = mode;
}

function setMode(mode: Mode): void {
  if (mode === prefs.mode) return;
  showMode(mode);
  changed();
}
for (const button of modeButtons)
  button.addEventListener("click", () => setMode(button.dataset.mode as Mode));
modeSelect.addEventListener("change", () => {
  const mode = MODES.find((m) => m === modeSelect.value);
  if (mode) setMode(mode);
});

// ---------- Number fields with their sliders ----------

type NumberKey = "length" | "words" | "pinLength";

/**
 * A slider and a number field holding one setting. The slider always applies; the field applies
 * on input only when its value is in range, marking it otherwise, and settles on change.
 */
function bindNumber(key: NumberKey, fieldId: string): void {
  const field = byId<HTMLInputElement>(fieldId);
  const range = byId<HTMLInputElement>(`${fieldId}-range`);
  const { min, max } = LIMITS[key];
  const show = () => {
    field.value = range.value = String(prefs[key]);
    field.removeAttribute("aria-invalid");
  };
  show();
  const apply = (value: number, settle: boolean) => {
    if (value === prefs[key]) return;
    prefs[key] = value;
    changed(settle);
  };
  range.addEventListener("input", () => {
    apply(Number(range.value), true);
    show();
  });
  const read = (): number | undefined => {
    const text = field.value.trim();
    return /^\d+$/.test(text) ? Number(text) : undefined;
  };
  field.addEventListener("input", () => {
    const value = read();
    if (value === undefined || value < min || value > max) {
      field.setAttribute("aria-invalid", "true");
      return;
    }
    field.removeAttribute("aria-invalid");
    range.value = String(value);
    apply(value, false);
  });
  field.addEventListener("change", () => {
    const value = read();
    if (value !== undefined) apply(Math.min(max, Math.max(min, value)), false);
    show();
  });
}
bindNumber("length", "length");
bindNumber("words", "words");
bindNumber("pinLength", "pin-length");

// ---------- Password options ----------

const setSwitches = [...document.querySelectorAll<HTMLButtonElement>("[data-set]")];
const setHint = byId("set-hint");
const symbolField = byId<HTMLInputElement>("symbol-set");
const symbolNote = byId("symbol-note");

/** The last chosen set cannot be switched off: it says why, to keyboard and screen readers too. */
function showLocks(): void {
  const chosen = chosenSets(prefs);
  let locked = false;
  for (const button of setSwitches) {
    const lock = chosen.length === 1 && chosen[0].name === button.dataset.set;
    locked ||= lock;
    if (lock) {
      button.setAttribute("aria-disabled", "true");
      button.setAttribute("aria-describedby", setHint.id);
    } else {
      button.removeAttribute("aria-disabled");
      button.removeAttribute("aria-describedby");
    }
  }
  setHint.hidden = !locked;
}

const listOf = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

function showSymbolNote(): void {
  const { set, ignored } = parseSymbols(symbolField.value);
  const leftOut = prefs.avoidLookAlikes ? lookAlikeSymbols(set) : [];
  const count = set.length - leftOut.length;
  const parts: string[] = [];
  if (leftOut.length)
    parts.push(
      `${listOf(leftOut)} left out as ${leftOut.length === 1 ? "a look-alike" : "look-alikes"}`
    );
  if (ignored.length)
    parts.push(`${listOf(ignored.map((c) => (c === " " ? "space" : c)))} ignored`);
  symbolNote.textContent = `${count} ${count === 1 ? "symbol" : "symbols"}${parts.length ? ` (${parts.join("; ")})` : ""}`;
}

for (const button of setSwitches) {
  const name = button.dataset.set as SetName;
  setOn(button, prefs[name]);
  // Before bindSwitch's own listener: a locked switch ignores the press.
  button.addEventListener("click", (event) => {
    if (button.getAttribute("aria-disabled") === "true") event.stopImmediatePropagation();
  });
  bindSwitch(button, (on) => {
    prefs[name] = on;
    showLocks();
    changed();
  });
}

const symbolReset = byId<HTMLButtonElement>("symbol-reset");
const showSymbolReset = () => {
  symbolReset.disabled = symbolField.value === DEFAULT_SYMBOLS;
};
function symbolsChanged(): void {
  prefs.symbolSet = parseSymbols(symbolField.value).set;
  showSymbolNote();
  showSymbolReset();
  showLocks();
  changed();
}
symbolField.value = prefs.symbolSet;
symbolField.addEventListener("input", symbolsChanged);
symbolReset.addEventListener("click", () => {
  symbolField.value = DEFAULT_SYMBOLS;
  symbolsChanged();
  // The button is disabled now: the field keeps the focus.
  symbolField.focus();
});
showSymbolReset();

function bindOption(id: string, key: "avoidLookAlikes" | "eachSet" | "capitalise" | "number") {
  const button = byId(id);
  setOn(button, prefs[key]);
  bindSwitch(button, (on) => {
    prefs[key] = on;
    showSymbolNote();
    showLocks();
    changed();
  });
}
bindOption("avoid-look-alikes", "avoidLookAlikes");
bindOption("each-set", "eachSet");
bindOption("capitalise", "capitalise");
const capitalise = byId<HTMLButtonElement>("capitalise");
const capitaliseHint = byId("capitalise-hint");
// Before bindSwitch's own listener: locked on while the words run together.
capitalise.addEventListener(
  "click",
  (event) => {
    if (capitalise.getAttribute("aria-disabled") === "true") event.stopImmediatePropagation();
  },
  { capture: true }
);
/** Words run together keep their capitals: the switch shows them on and cannot be turned off. */
function showCapitalise(): void {
  const locked = prefs.separator === "";
  setOn(capitalise, capitalises(prefs));
  capitaliseHint.hidden = !locked;
  if (locked) {
    capitalise.setAttribute("aria-disabled", "true");
    capitalise.setAttribute("aria-describedby", capitaliseHint.id);
  } else {
    capitalise.removeAttribute("aria-disabled");
    capitalise.removeAttribute("aria-describedby");
  }
}
bindOption("add-number", "number");

const separatorButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-separator]")];
const showSeparator = () => {
  for (const button of separatorButtons)
    setPressed(button, button.dataset.separator === prefs.separator);
  showCapitalise();
};
for (const button of separatorButtons)
  button.addEventListener("click", () => {
    prefs.separator = button.dataset.separator as Separator;
    showSeparator();
    changed();
  });
showSeparator();

// ---------- Settings ----------

bindMenu(byId("settings-button"), byId("settings"), { align: "end" });
const countButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-count]")];
const showCount = () => {
  for (const button of countButtons)
    setPressed(button, Number(button.dataset.count) === prefs.count);
};
for (const button of countButtons)
  button.addEventListener("click", () => {
    const count = COUNTS.find((c) => c === Number(button.dataset.count));
    if (!count || count === prefs.count) return;
    prefs.count = count;
    showCount();
    save();
    generate();
  });
showCount();

const colour = byId("colour");
setOn(colour, prefs.colour);
bindSwitch(colour, (on) => {
  prefs.colour = on;
  save();
  // Only how the results look changes: the same results, an open Spell and a row's message kept.
  list.querySelectorAll<HTMLElement>(".password-value").forEach((code, i) => {
    if (!hidden(code)) colourText(code, results[i].text);
  });
});

const hide = byId("hide");
setOn(hide, prefs.hide);
bindSwitch(hide, (on) => {
  prefs.hide = on;
  save();
  // The same results, every row hidden or every row shown.
  endRoll();
  renderResults();
});

// ---------- First paint ----------

showMode(prefs.mode);
showSymbolNote();
showLocks();
showStrength();
generate();
