import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { DEFAULT_SYMBOLS } from "../../apps/password/src/lib/charsets.js";

const errorLists = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  errorLists.set(page, errors);
});
test.afterEach(async ({ page }) => {
  expect(errorLists.get(page)).toEqual([]);
});

const values = (page: Page) => page.locator("#results .password-value").allTextContents();
const strength = (page: Page) => page.locator("#strength-shown");

type Copied = { copied?: string; refuseCopy?: boolean };

/** Before the page loads: a clipboard that records what is written, or refuses when told to. */
async function fakeClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", {
      configurable: true,
      get: () => ({
        writeText: async (text: string) => {
          const w = window as Copied;
          if (w.refuseCopy) throw new Error("Denied");
          w.copied = text;
        },
      }),
    });
  });
}

test("Password draws five passwords at the defaults, with their exact strength", async ({
  page,
}) => {
  await page.goto("/Tools/password/");
  await expect(page.locator("#results .password-item")).toHaveCount(5);
  for (const value of await values(page)) {
    expect(value).toHaveLength(20);
    // At least one of each set, on by default.
    expect(value).toMatch(/[a-z]/);
    expect(value).toMatch(/[A-Z]/);
    expect(value).toMatch(/[0-9]/);
    expect(value).toMatch(/[^a-zA-Z0-9]/);
  }
  await expect(strength(page)).toHaveText("130.9 bits, Very strong");
  await expect(page.locator("#meter")).toHaveAttribute("data-strength", "very-strong");
  // Results are never form fields, so a password manager does not offer to save them.
  await expect(page.locator("#results input, #results textarea")).toHaveCount(0);

  // Generate draws a fresh set and says so; the list itself is not read out.
  const before = await values(page);
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("5 new passwords");
  expect(await values(page)).not.toEqual(before);
  await expect(page.locator("#results")).not.toHaveAttribute("aria-live");

  // Without the rule, the count is n^L.
  await page.locator("#each-set").click();
  await expect(strength(page)).toHaveText("131.0 bits, Very strong");
  await expect(page.locator("#results-status")).toHaveText("");
});

/** Records every text the first result shows from now on, with when it did. */
const watchRoll = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { roll: [number, string][] };
    const first = () => document.querySelector("#results .password-value")?.textContent ?? "";
    w.roll = [];
    new MutationObserver(() => {
      if (first() !== w.roll.at(-1)?.[1]) w.roll.push([performance.now(), first()]);
    }).observe(document.querySelector("#results")!, { childList: true, subtree: true });
  });
const rolled = (page: Page) =>
  page.evaluate(() => (window as unknown as { roll: [number, string][] }).roll);

test("Generate rolls through passwords, slow, fast, then slow, and settles at a press", async ({
  page,
}) => {
  await fakeClipboard(page);
  await page.goto("/Tools/password/");
  const height = (await page.locator("#results").boundingBox())!.height;
  await watchRoll(page);
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("5 new passwords");
  const roll = await rolled(page);
  expect(roll.length).toBeGreaterThan(10);
  // Each one is a whole password at the same options, and they differ.
  for (const [, text] of roll) expect(text).toHaveLength(20);
  expect(new Set(roll.map(([, text]) => text)).size).toBeGreaterThan(10);
  const gaps = roll.slice(1).map(([at], i) => at - roll[i][0]);
  const middle = gaps.slice(Math.floor(gaps.length / 2) - 2, Math.floor(gaps.length / 2) + 2);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  expect(mean(gaps.slice(-2))).toBeGreaterThan(1.5 * mean(middle));
  // It has stopped, on what Copy gives.
  const shown = await values(page);
  await page.waitForTimeout(300);
  expect(await values(page)).toEqual(shown);
  expect((await page.locator("#results").boundingBox())!.height).toBe(height);

  // Copy in the middle of a roll settles it: what is copied is what stays.
  await page.locator("#generate").click();
  await page.getByRole("button", { name: "Copy result 1" }).click();
  await expect(page.locator(".password-row-message").first()).toHaveText("Copied");
  const copied = await page.evaluate(() => (window as Copied).copied);
  expect((await values(page))[0]).toBe(copied);
  await page.waitForTimeout(1600);
  expect((await values(page))[0]).toBe(copied);

  // An option changed in the middle of one ends it too, and does not start another.
  await page.locator("#generate").click();
  await page.locator("#length-range").fill("8");
  const short = await values(page);
  for (const value of short) expect(value).toHaveLength(8);
  await page.waitForTimeout(300);
  expect(await values(page)).toEqual(short);
});

test("a roll of passphrases moves nothing below it, and reduced motion has none", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/Tools/password/");
  await page.locator("#mode-select").selectOption("passphrase");
  await expect(page.locator("#results .password-item")).toHaveCount(5);
  // Passphrases differ in length and wrap: the list is as tall as its last set throughout.
  const heights = await page.evaluate(async () => {
    document.getElementById("generate")!.click();
    const seen = new Set<number>();
    while (!document.getElementById("results-status")!.textContent) {
      seen.add(Math.round(document.getElementById("results")!.getBoundingClientRect().height));
      await new Promise(requestAnimationFrame);
    }
    seen.add(Math.round(document.getElementById("results")!.getBoundingClientRect().height));
    return [...seen];
  });
  expect(heights).toHaveLength(1);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchRoll(page);
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("5 new passphrases");
  expect(await rolled(page)).toHaveLength(1);
});

test("length follows the slider; the field applies only in range and settles on change", async ({
  page,
}) => {
  await page.goto("/Tools/password/");
  const field = page.locator("#length");
  const range = page.locator("#length-range");
  await range.fill("8");
  await expect(field).toHaveValue("8");
  for (const value of await values(page)) expect(value).toHaveLength(8);
  await expect(strength(page)).toHaveText("51.3 bits, Fair");
  // Arrow keys step the slider; the strength is announced once it settles.
  await range.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(field).toHaveValue("11");
  await expect(page.locator("#strength-said")).toHaveText(await strength(page).innerText());

  // Out of range: marked, the old results kept.
  const kept = await values(page);
  await field.fill("200");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(await values(page)).toEqual(kept);
  await field.press("Tab");
  await expect(field).toHaveValue("128");
  await expect(field).not.toHaveAttribute("aria-invalid");
  await expect(range).toHaveValue("128");
  for (const value of await values(page)) expect(value).toHaveLength(128);

  await field.fill("");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.press("Tab");
  await expect(field).toHaveValue("128");
  await field.fill("12");
  for (const value of await values(page)) expect(value).toHaveLength(12);

  // Kept for the next visit.
  await page.reload();
  await expect(field).toHaveValue("12");
  for (const value of await values(page)) expect(value).toHaveLength(12);
});

test("the last set cannot be switched off, and an emptied symbol set is not a set", async ({
  page,
}) => {
  await page.goto("/Tools/password/");
  await page.locator("#set-lower").click();
  await page.locator("#set-upper").click();
  await expect(page.locator("#set-hint")).toBeHidden();
  const card = page.locator("#options-password");
  const height = (await card.boundingBox())!.height;
  await page.locator("#set-digits").click();
  await expect(page.locator("#set-hint")).toBeVisible();
  // Said beside the heading: nothing in the card moves.
  expect((await card.boundingBox())!.height).toBe(height);
  const symbols = page.locator("#set-symbols");
  await expect(symbols).toHaveAttribute("aria-disabled", "true");
  await expect(symbols).toHaveAttribute("aria-describedby", "set-hint");
  await expect(page.locator("#set-hint")).toHaveText("One set must stay on");
  // It still takes focus, and ignores a press.
  await symbols.focus();
  await page.keyboard.press("Space");
  await symbols.dispatchEvent("click");
  await expect(symbols).toHaveAttribute("aria-checked", "true");
  for (const value of await values(page)) expect(value).toMatch(/^[^a-zA-Z0-9]{20}$/);
  await expect(strength(page)).toHaveText("100.0 bits, Very strong");

  // The symbol field: what it ignores and what the look-alike switch leaves out.
  const field = page.locator("#symbol-set");
  const note = page.locator("#symbol-note");
  await expect(note).toHaveText("32 symbols");
  const reset = page.locator("#symbol-reset");
  await expect(reset).toBeDisabled();
  await field.fill("!é #!a");
  await expect(note).toHaveText("2 symbols (é, space and a ignored)");
  // Reset brings back every symbol, and the field keeps the focus.
  await reset.click();
  await expect(field).toHaveValue(DEFAULT_SYMBOLS);
  await expect(note).toHaveText("32 symbols");
  await expect(reset).toBeDisabled();
  await expect(field).toBeFocused();
  await field.fill("!é #!a");
  for (const value of await values(page)) expect(value).toMatch(/^[!#]{20}$/);
  await field.fill("!#|");
  await page.locator("#avoid-look-alikes").click();
  await expect(note).toHaveText("2 symbols (| left out as a look-alike)");
  await expect(field).toHaveValue("!#|");

  // Emptied, symbols are no set: nothing to draw, and no switch is locked.
  await field.fill("|");
  await expect(page.locator("#results-message-text")).toHaveText(
    "Choose at least one character set"
  );
  await expect(page.locator("#retry")).toBeHidden();
  await expect(page.locator("#results .password-item")).toHaveCount(0);
  await expect(strength(page)).toHaveText("");
  await expect(symbols).not.toHaveAttribute("aria-disabled");
  await page.locator("#set-digits").click();
  await expect(page.locator("#set-digits")).toHaveAttribute("aria-disabled", "true");
  // 0 and 1 are look-alikes: 8 digits left.
  for (const value of await values(page)) expect(value).toMatch(/^[2-9]{20}$/);
  await expect(strength(page)).toHaveText("60.0 bits, Fair");
});

test("Passphrase loads its word list, then counts words, a number and separators", async ({
  page,
}) => {
  await page.goto("/Tools/password/");
  await page.locator('[data-mode="passphrase"]').click();
  await expect(page.locator("#results .password-item")).toHaveCount(5);
  await expect(page.locator("#options-passphrase")).toBeVisible();
  await expect(page.locator("#options-password")).toBeHidden();
  for (const value of await values(page)) {
    expect(value).toMatch(/^[a-z-]+$/);
    expect(value.length).toBeGreaterThan(17);
  }
  await expect(strength(page)).toHaveText("77.5 bits, Strong");

  await page.locator("#add-number").click();
  await expect(strength(page)).toHaveText("83.4 bits, Strong");
  for (const value of await values(page)) expect(value.match(/[0-9]/g)).toHaveLength(1);
  // Run together, the words keep their capitals whatever the switch said, so the strength stays.
  const capitalise = page.locator("#capitalise");
  await page.locator('[data-separator=""]').click();
  await expect(capitalise).toHaveAttribute("aria-checked", "true");
  await expect(capitalise).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("#capitalise-hint")).toHaveText("Capitals mark the words");
  await capitalise.dispatchEvent("click");
  await expect(capitalise).toHaveAttribute("aria-checked", "true");
  await expect(strength(page)).toHaveText("83.4 bits, Strong");
  for (const value of await values(page)) {
    expect(value).toMatch(/^(?:[A-Z][a-z-]*[0-9]?){6}$/);
    expect(value.split(/(?=[A-Z])/)).toHaveLength(6);
  }
  await page.locator('[data-separator=" "]').click();
  await expect(capitalise).toHaveAttribute("aria-checked", "false");
  await expect(capitalise).not.toHaveAttribute("aria-disabled");
  await expect(page.locator("#capitalise-hint")).toBeHidden();
  await page.locator("#capitalise").click();
  await expect(strength(page)).toHaveText("83.4 bits, Strong");
  for (const value of await values(page)) {
    const words = value.split(" ");
    expect(words).toHaveLength(6);
    for (const word of words) expect(word).toMatch(/^[A-Z][a-z-]*[0-9]?$/);
  }
  await page.locator("#words-range").fill("3");
  // 3 · 12.92 bits, and log2(30) for the number.
  await expect(strength(page)).toHaveText("43.6 bits, Weak");
  await expect(page.locator("#meter")).toHaveAttribute("data-strength", "weak");

  // Spell, word by word, closed again by new results.
  const first = page.locator("#results .password-item").first();
  const spell = first.locator(".password-spell-button");
  await spell.click();
  await expect(spell).toHaveAttribute("aria-expanded", "true");
  const items = first.locator(".password-spell li");
  await expect(items.nth(1)).toHaveText(/^(space|[a-z]+)$/);
  expect(await items.allTextContents()).toContain("space");
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("5 new passphrases");
  await expect(page.locator(".password-spell-button").first()).toHaveAttribute(
    "aria-expanded",
    "false"
  );

  // Each mode keeps its own options.
  await page.locator('[data-mode="password"]').click();
  for (const value of await values(page)) expect(value).toHaveLength(20);
  await page.reload();
  await expect(page.locator('[data-mode="password"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-mode="passphrase"]').click();
  await expect(page.locator("#words")).toHaveValue("3");
  await expect(page.locator('[data-separator=" "]')).toHaveAttribute("aria-pressed", "true");
});

test.describe("without the site worker", () => {
  test.use({ serviceWorkers: "block" });

  test("a word list that fails to load says so and offers Retry", async ({ page }) => {
    await page.route(/words-[^/]*\.js$/, (route) => route.abort());
    await page.goto("/Tools/password/");
    await page.locator('[data-mode="passphrase"]').click();
    await expect(page.locator("#results-message")).toContainText(
      "The word list could not be loaded."
    );
    await page.unroute(/words-[^/]*\.js$/);
    await page.locator("#retry").click();
    await expect(page.locator("#results .password-item")).toHaveCount(5);
    await expect(page.locator("#results-message")).toBeHidden();
    // Chromium logs the aborted request; nothing else may be logged.
    const errors = errorLists.get(page)!;
    errorLists.set(
      page,
      errors.filter((e) => !e.includes("Failed to load resource"))
    );
  });
});

test("a PIN is digits only, and its strength says weak", async ({ page }) => {
  // Password and PIN never load the word list.
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.goto("/Tools/password/");
  await page.locator('[data-mode="pin"]').click();
  for (const value of await values(page)) expect(value).toMatch(/^[0-9]{6}$/);
  await expect(strength(page)).toHaveText("19.9 bits, Weak");
  await page.locator("#pin-length").fill("12");
  for (const value of await values(page)) expect(value).toMatch(/^[0-9]{12}$/);
  await page.locator(".password-spell-button").first().click();
  await expect(page.locator(".password-spell").first().locator("li")).toHaveCount(12);
  expect(requested.filter((url) => /words-[^/]*\.js/.test(url))).toEqual([]);
});

test("Settings choose how many results and whether characters are coloured", async ({ page }) => {
  await page.goto("/Tools/password/");
  await page.locator("#settings-button").click();
  await page.locator('[data-count="10"]').click();
  await expect(page.locator("#results .password-item")).toHaveCount(10);
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("10 new passwords");
  await expect(page.locator("#results .password-digit").first()).toBeVisible();
  const shown = await values(page);
  const spell = page.locator(".password-spell-button").first();
  await spell.click();
  // Generate closed the menu.
  await page.locator("#settings-button").click();
  // Colour changes only how they look: the same results, drawn again.
  await page.locator("#colour").click();
  await expect(page.locator("#results .password-digit, #results .password-symbol")).toHaveCount(0);
  expect(await values(page)).toEqual(shown);
  await expect(spell).toHaveAttribute("aria-expanded", "true");
  await page.locator('[data-count="1"]').click();
  await expect(page.locator("#results .password-item")).toHaveCount(1);
  await page.reload();
  await expect(page.locator("#results .password-item")).toHaveCount(1);
  await expect(page.locator("#results .password-digit, #results .password-symbol")).toHaveCount(0);
});

test("Copy puts one result on the clipboard, or selects it when refused", async ({ page }) => {
  await fakeClipboard(page);
  await page.goto("/Tools/password/");
  const second = page.locator("#results .password-item").nth(1);
  await second.getByRole("button", { name: "Copy result 2" }).click();
  await expect(second.locator(".password-row-message")).toHaveText("Copied");
  const copied = await page.evaluate(() => (window as Copied).copied);
  expect(copied).toBe(await second.locator(".password-value").textContent());
  // The strength note keeps its job; the row message clears with new results.
  await expect(strength(page)).toHaveText("130.9 bits, Very strong");
  await page.locator("#generate").click();
  await expect(page.locator(".password-row-message:not(:empty)")).toHaveCount(0);

  await page.evaluate(() => ((window as Copied).refuseCopy = true));
  const first = page.locator("#results .password-item").first();
  await first.getByRole("button", { name: "Copy result 1" }).click();
  await expect(first.locator(".password-row-message")).toHaveText(
    "Copy blocked: the text is selected."
  );
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(
    await first.locator(".password-value").textContent()
  );
});

test("Hide results shows dots until a row's eye; Copy still copies the result", async ({
  page,
}) => {
  await fakeClipboard(page);
  await page.goto("/Tools/password/");
  const shown = await values(page);
  await page.locator("#settings-button").click();
  await page.locator("#hide").click();
  await page.keyboard.press("Escape");
  const rows = page.locator("#results .password-item");
  const first = rows.first();
  const value = first.locator(".password-value");
  // The same results, each the same dots whatever its length, read as "Hidden".
  await expect(page.locator("#results .password-value[data-hidden]")).toHaveCount(5);
  await expect(value.locator("[aria-hidden]")).toHaveText("•".repeat(12));
  await expect(value).toHaveText(`${"•".repeat(12)}Hidden`);
  await expect(first.locator(".password-spell-button")).toBeDisabled();

  await first.getByRole("button", { name: "Copy result 1" }).click();
  expect(await page.evaluate(() => (window as Copied).copied)).toBe(shown[0]);

  const eye = first.getByRole("button", { name: "Show result 1" });
  await eye.click();
  await expect(eye).toHaveAttribute("aria-pressed", "true");
  await expect(value).toHaveText(shown[0]);
  await expect(rows.nth(1).locator(".password-value[data-hidden]")).toHaveCount(1);
  await first.locator(".password-spell-button").click();
  await expect(first.locator(".password-spell")).toBeVisible();
  await eye.click();
  await expect(value).toHaveText(`${"•".repeat(12)}Hidden`);
  await expect(first.locator(".password-spell")).toBeHidden();

  // A refused copy of a hidden result selects nothing.
  await page.evaluate(() => ((window as Copied).refuseCopy = true));
  await first.getByRole("button", { name: "Copy result 1" }).click();
  await expect(first.locator(".password-row-message")).toHaveText(
    "Copy blocked: show it to select it."
  );
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("");

  // New results come hidden, the roll included; the setting is kept.
  await eye.click();
  await page.locator("#generate").click();
  await expect(page.locator("#results-status")).toHaveText("5 new passwords");
  await expect(page.locator("#results .password-value[data-hidden]")).toHaveCount(5);
  await page.reload();
  await expect(page.locator("#results .password-value[data-hidden]")).toHaveCount(5);
  await page.locator("#settings-button").click();
  await page.locator("#hide").click();
  await expect(page.locator("#results .password-value[data-hidden]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show result 1" })).toHaveCount(0);
});

test("a reload shows the mode last used from the first paint", async ({ page }) => {
  await page.goto("/Tools/password/");
  await page.locator('[data-mode="pin"]').click();
  await page.route("**/assets/index-*.js", (route) => route.abort());
  await page.reload();
  // Before any script of the app has run.
  await expect(page.locator('[data-mode="pin"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#options-pin")).toBeVisible();
  await expect(page.locator("#options-password")).toBeHidden();
  errorLists.set(page, []);
});

test("the header fits from 320px to 1280px, in one row with no sideways scroll", async ({
  page,
}) => {
  await page.goto("/Tools/password/");
  for (const width of [320, 360, 390, 404, 405, 480, 531, 532, 640, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const fit = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
      const end = document.querySelector(".ui-header-end")!.getBoundingClientRect();
      const shown = (selector: string) =>
        getComputedStyle(document.querySelector(selector)!).display !== "none";
      return {
        page: document.documentElement.scrollWidth <= innerWidth,
        header: header.scrollWidth <= header.clientWidth && header.offsetHeight < 60,
        end: end.right <= innerWidth,
        words: getComputedStyle(document.querySelector(".ui-app-name")!).position !== "absolute",
        buttons: shown(".password-modes"),
        picker: shown(".ui-view-picker"),
      };
    });
    expect(fit, `at ${width}px`).toEqual({
      page: true,
      header: true,
      end: true,
      words: width > 531,
      buttons: width >= 405,
      picker: width < 405,
    });
  }
  // On a phone the modes are a dropdown, and the cog, theme switch and Help stay in the bar.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator("#mode-select").selectOption("passphrase");
  await expect(page.locator("#options-passphrase")).toBeVisible();
  await expect(page.locator("#results .password-item")).toHaveCount(5);
  for (const id of ["#settings-button", "#theme-toggle", "#help-toggle"])
    await expect(page.locator(id)).toBeInViewport();
  await page.locator("#words-range").fill("12");
  await page.locator(".password-spell-button").first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator("#mode-select").selectOption("password");
  await page.locator("#length").fill("128");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Password has no automated WCAG A/AA violations in either theme", async ({ page }) => {
  // Many screens, each checked in both themes.
  test.slow();
  const scan = async (what: string) => {
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) })),
        `${what} in ${theme}`
      ).toEqual([]);
    }
  };
  await page.goto("/Tools/password/");
  await page.locator(".password-spell-button").first().click();
  await scan("Password, spelt");
  await page.locator("#set-lower").click();
  await page.locator("#set-upper").click();
  await page.locator("#set-digits").click();
  await scan("Password with a locked set");
  await page.locator("#symbol-set").fill("");
  await scan("Password with nothing to draw");
  await page.locator('[data-mode="passphrase"]').click();
  await expect(page.locator("#results .password-item")).toHaveCount(5);
  await scan("Passphrase");
  await page.locator('[data-mode="pin"]').click();
  await scan("PIN");
  await page.locator("#settings-button").click();
  await scan("Settings");
  await page.locator("#hide").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Show result 2" }).click();
  await scan("PINs hidden, one shown");
  await page.locator("#help-toggle").click();
  await scan("Help");
  await page.setViewportSize({ width: 320, height: 800 });
  await scan("a phone");
});
