import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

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

/** A side's text, by its accessible name. */
const side = (page: Page, name: "Before" | "After") => page.getByRole("textbox", { name });

/** Opens Diff on a draft, as another app opening it would. */
async function openWith(page: Page, value: Record<string, unknown>) {
  await page.goto("/Tools/");
  await page.evaluate((v) => {
    sessionStorage.setItem("tools.diff.draft", JSON.stringify({ version: 1, value: v }));
  }, value);
  await page.goto("/Tools/diff/");
}

const lines = (n: number, f = (i: number) => `line ${i}`) =>
  Array.from({ length: n }, (_, i) => f(i) + "\n").join("");

/** Drops files on an element, as a file manager would. */
async function drop(page: Page, selector: string, files: { name: string; text: string }[]) {
  await page
    .locator(selector)
    .first()
    .evaluate((target, list) => {
      const data = new DataTransfer();
      for (const f of list) data.items.add(new File([f.text], f.name));
      target.dispatchEvent(
        new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })
      );
    }, files);
}

test("typing in both sides updates the counter, and F7 and Alt+↓ move through the changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/diff/");
  await expect(page.locator("#counter")).toHaveText("No changes");
  await expect(page.locator("#next")).toBeDisabled();
  await side(page, "Before").click();
  await page.keyboard.type("one\ntwo\nthree\nfour\n");
  await expect(page.locator("#counter")).toHaveText(/of 1$/);
  await side(page, "After").click();
  await page.keyboard.type("one\nTWO\nthree\nfour\nfive\n");
  await expect(page.locator("#counter")).toHaveText(/^– of 2$/);
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("F7");
  await expect(page.locator("#counter")).toHaveText("1 of 2");
  await expect(page.locator("#announce")).toHaveText("Change 1 of 2: line 2");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.locator("#counter")).toHaveText("2 of 2");
  // Round to the first again, and back with Shift+F7 and Alt+↑.
  await page.keyboard.press("F7");
  await expect(page.locator("#counter")).toHaveText("1 of 2");
  await page.keyboard.press("Shift+F7");
  await expect(page.locator("#counter")).toHaveText("2 of 2");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(page.locator("#counter")).toHaveText("1 of 2");
  // The editor's own Alt+↓ (move line) did not run: the texts are as typed.
  await expect(side(page, "After")).toHaveText(/oneTWOthreefourfive/);
  // The counter keeps its width whatever it says.
  const widths = new Set<number>();
  for (const key of ["F7", "F7"]) {
    widths.add((await page.locator("#counter").boundingBox())!.width);
    await page.keyboard.press(key);
  }
  expect(widths.size).toBe(1);
});

test("a paste is held to the 10 MiB cap by what it leaves, not what it replaces", async ({
  page,
}) => {
  await page.goto("/Tools/diff/");
  // 6.6 MB in After, from a dropped file.
  await page.locator("#after-editor").evaluate((target) => {
    const data = new DataTransfer();
    data.items.add(new File(["after line\n".repeat(600_000)], "big.txt"));
    target.dispatchEvent(
      new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })
    );
  });
  await expect(page.locator("#after-note")).toHaveText("big.txt · 600,000 lines");
  const paste = () =>
    side(page, "After").evaluate((target) => {
      const text = "pasted line\n".repeat(550_000);
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      // Firefox keeps a page from reading `clipboardData` made by a script, and takes the text
      // from two fields of its own.
      const init = { clipboardData, dataType: "text/plain", data: text };
      target.dispatchEvent(
        new ClipboardEvent("paste", { ...init, bubbles: true, cancelable: true })
      );
    });
  // Select all and paste a new version of the same size: allowed.
  await side(page, "After").click();
  await page.keyboard.press("ControlOrMeta+a");
  await paste();
  await expect(page.locator("#after-note")).toHaveText("big.txt · 550,000 lines");
  // Added to what is there, the same paste would pass the cap.
  await page.keyboard.press("ControlOrMeta+End");
  await paste();
  await expect(page.locator("#after-note")).toContainText("That paste is too large");
  await expect(page.locator("#after-note")).toContainText("550,000 lines");
});

test("a fold bar opens from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const before = lines(40);
  await openWith(page, { before, after: before.replace("line 20\n", "line twenty\n") });
  const bars = page.locator(".cm-merge-b .cm-collapsedLines");
  await expect(bars).toHaveCount(2);
  await expect(bars.first()).toHaveAttribute("tabindex", "0");
  await bars.first().focus();
  await page.keyboard.press("Enter");
  await expect(bars).toHaveCount(1);
  await bars.first().focus();
  await page.keyboard.press(" ");
  await expect(bars).toHaveCount(0);
  // Bars that come back with the setting are reachable too.
  await page.locator("#settings-btn").click();
  const fold = page.locator("#settings-menu").getByRole("switch", { name: "Fold unchanged" });
  await fold.click();
  await fold.click();
  await page.keyboard.press("Escape");
  await expect(bars).toHaveCount(2);
  await expect(bars.first()).toHaveAttribute("tabindex", "0");
});

test("Swap exchanges the sides; the View menu's three choices", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, { before: "old\n", after: "new\n", beforeName: "a.txt" });
  await expect(page.locator("#before-note")).toContainText("a.txt");
  await page.locator("#swap").click();
  await expect(side(page, "Before")).toHaveText("new");
  await expect(side(page, "After")).toHaveText("old");
  await expect(page.locator("#after-note")).toContainText("a.txt");

  const choose = async (name: string) => {
    await page.locator("#view-btn").click();
    await page.locator("#view-menu").getByRole("radio", { name }).click();
  };
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "split");
  await choose("Unified");
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "unified");
  await expect(page.locator(".cm-deletedLine")).toHaveText("new");
  // Kept at every width until Automatic is chosen again.
  await page.setViewportSize({ width: 1000, height: 800 });
  await choose("Side by side");
  await page.setViewportSize({ width: 500, height: 800 });
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "split");
  await page.setViewportSize({ width: 1000, height: 800 });
  await choose("Automatic");
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "split");
  await page.setViewportSize({ width: 500, height: 800 });
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "unified");
  await page.reload();
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "unified");
});

test("unified at 390px folds Before's card to its heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openWith(page, { before: "a\nb\nc\n", after: "a\nB\nc\n", beforeName: "notes.txt" });
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "unified");
  await expect(page.locator("#before-note")).toHaveText("notes.txt · 3 lines");
  await expect(page.locator("#before-editor")).toBeHidden();
  await expect(page.locator(".cm-deletedLine")).toHaveText("b");
  await expect(page.locator(".cm-deletedLine del")).toHaveCSS(
    "text-decoration-line",
    "line-through"
  );
  await page.locator("#before-fold").click();
  await expect(page.locator("#before-editor")).toBeVisible();
  // Before's edits re-compare After.
  await side(page, "Before").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("a\nB\nc\n");
  await expect(page.locator("#counter")).toHaveText("No changes");
  await expect(page.locator("#before-editor")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a reload restores the draft; a draft of another version is refused", async ({ page }) => {
  await page.goto("/Tools/diff/");
  await side(page, "Before").click();
  await page.keyboard.type("kept");
  await side(page, "After").click();
  await page.keyboard.type("also kept");
  await page.waitForTimeout(700);
  await page.reload();
  await expect(side(page, "Before")).toHaveText("kept");
  await expect(side(page, "After")).toHaveText("also kept");
  // Written from another page: leaving Diff saves its own draft.
  await page.goto("/Tools/");
  await page.evaluate(() =>
    sessionStorage.setItem("tools.diff.draft", JSON.stringify({ version: 9, value: {} }))
  );
  await page.goto("/Tools/diff/");
  await expect(page.locator("#alert")).toContainText("Clear this app's session storage");
  // A drop clears its own messages, not this one: nothing is saved while it stands.
  await drop(page, "#main", [{ name: "x.txt", text: "x" }]);
  await expect(side(page, "Before")).toHaveText("x");
  await expect(page.locator("#alert")).toContainText("Clear this app's session storage");
  await page.reload();
  // Not written over.
  await expect(page.locator("#alert")).toContainText("Clear this app's session storage");
});

test("a CRLF file against an LF one says so; three dropped files are refused", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/diff/");
  await drop(page, "#main", [
    { name: "windows.txt", text: "a\r\nb\r\n" },
    { name: "unix.txt", text: "a\nb\n" },
  ]);
  await expect(page.locator("#before-note")).toContainText("windows.txt");
  await expect(page.locator("#after-note")).toContainText("unix.txt");
  await expect(page.locator("#status-text")).toHaveText(
    "Only the line endings differ: Before uses CRLF, After uses LF."
  );
  // The carriage returns are drawn, and kept.
  await expect(page.locator(".cm-merge-a .cm-specialChar").first()).toHaveText("␍");
  await drop(page, "#main", [
    { name: "1.txt", text: "1" },
    { name: "2.txt", text: "2" },
    { name: "3.txt", text: "3" },
  ]);
  await expect(page.locator("#alert")).toHaveText("Diff compares two files at a time.");
  await expect(page.locator("#before-note")).toContainText("windows.txt");
  // One file on After's text fills After.
  await drop(page, ".cm-merge-b .cm-content", [{ name: "x.json", text: '{"a": 1}' }]);
  await expect(side(page, "After")).toHaveText('{"a": 1}');
  // Not text.
  await page.locator("#main").evaluate((target) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([0x89, 0x50, 0x00, 0xff])], "photo.png"));
    target.dispatchEvent(
      new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })
    );
  });
  await expect(page.locator("#after-note")).toContainText(
    "photo.png is not text: Diff compares UTF-8 text."
  );
  await expect(side(page, "After")).toHaveText('{"a": 1}');
});

test("undo and redo bring back the file name with the text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/diff/");
  const before = page.locator("#before-note");
  await drop(page, ".cm-merge-a .cm-content", [{ name: "first.txt", text: "one\n" }]);
  await drop(page, ".cm-merge-a .cm-content", [{ name: "second.txt", text: "two\n" }]);
  await expect(before).toContainText("second.txt");
  await page.locator("#before-clear").click();
  await expect(before).not.toContainText(".txt");
  await side(page, "Before").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side(page, "Before")).toHaveText("two");
  await expect(before).toContainText("second.txt");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side(page, "Before")).toHaveText("one");
  await expect(before).toContainText("first.txt");
  await page.keyboard.press("ControlOrMeta+y");
  await expect(before).toContainText("second.txt");
  // The same text under another name is a step of its own.
  await drop(page, ".cm-merge-a .cm-content", [{ name: "copy.txt", text: "two\n" }]);
  await expect(before).toContainText("copy.txt");
  await side(page, "Before").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(before).toContainText("second.txt");
  // The draft keeps the name undo brought back.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator("#before-note")).toContainText("second.txt");
});

test("Ignore line endings finds only the real change, as typing pauses, with an exact patch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/diff/");
  await drop(page, "#main", [
    { name: "windows.txt", text: "one\r\ntwo\r\nthree\r\n" },
    { name: "unix.txt", text: "one\nTWO\nthree\n" },
  ]);
  await expect(page.locator("#counter")).toHaveText(/of 1$/);
  await page.locator("#settings-btn").click();
  await page.locator("#settings-menu").getByRole("switch", { name: "Ignore line endings" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "plain");
  await expect(page.locator("#view-btn")).toBeDisabled();
  await expect(page.locator("#status-text")).toHaveText("Ignoring line endings.");
  await expect(page.locator(".diff-changed-b")).toHaveText("TWO");
  // An edit is compared again once typing pauses.
  await side(page, "After").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("four\n");
  await expect(page.locator("#counter")).toHaveText("– of 2");
  await expect(page.locator(".diff-added")).toHaveText("four");
  await page.locator("#next").click();
  await expect(page.locator("#counter")).toHaveText("1 of 2");
  await expect(page.locator("#announce")).toHaveText("Change 1 of 2: line 2");
  // The patch has every difference, line endings too, so it gives After.
  await page.locator("#patch-btn").click();
  const downloading = page.waitForEvent("download");
  await page.locator("#download-diff").click();
  const patch = await readFile(await (await downloading).path(), "utf8");
  expect(patch).toContain("\n-one\r\n");
  expect(patch).toContain("\n+one\n");
  // Kept across a reload, as a setting.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator("#status-text")).toHaveText("Ignoring line endings.");
  await page.locator("#settings-btn").click();
  await page.locator("#settings-menu").getByRole("switch", { name: "Ignore line endings" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#main")).toHaveAttribute("data-layout", "split");
  await expect(page.locator(".diff-changed-b")).toHaveCount(0);
});

test("JSON mode with reordered keys reports no differences, and Text keeps undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, { before: '{"a": 1, "b": [1, 2]}', after: '{"b": [1, 2], "a": 1}' });
  await expect(page.locator("#status-text")).toContainText("Both sides are JSON.");
  await side(page, "After").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" ");
  await page.locator("#compare-json").click();
  await expect(page.locator("button[data-mode=json]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#main")).not.toHaveAttribute("aria-pressed");
  await expect(page.locator("#status-text")).toHaveText("No differences in meaning.");
  await expect(page.locator("#counter")).toHaveText("No changes");
  await expect(page.locator("#view-btn")).toBeDisabled();
  // A change is listed, and Next selects it.
  await side(page, "After").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type('"c": null, ');
  await expect(page.locator(".diff-row")).toHaveCount(1);
  await expect(page.locator(".diff-row")).toContainText("added");
  await expect(page.locator(".diff-row-path")).toHaveText("c");
  await page.locator("#next").click();
  await expect(page.locator("#counter")).toHaveText("1 of 1");
  await expect(page.locator(".diff-row")).toHaveAttribute("aria-current", "true");
  // Back to Text: the editors and their undo history are the same.
  await page.locator("button[data-mode=text]").click();
  await expect(page.locator(".diff-changes")).toBeHidden();
  await side(page, "After").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side(page, "After")).toHaveText('{"b": [1, 2], "a": 1} ');
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side(page, "After")).toHaveText('{"b": [1, 2], "a": 1}');
});

test("invalid JSON shows its error, and Open in JSON opens the JSON app on it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, { before: '{"a": }', after: '{"a": 1}', mode: "json" });
  await expect(page.locator("#before-note")).toContainText("Not JSON, line 1");
  await expect(page.locator("#before-note")).toHaveAttribute("data-error", "true");
  await expect(page.locator(".cm-error-mark, .cm-error-mark-empty").first()).toBeAttached();
  await expect(page.locator("#status-text")).toHaveText("Before is not JSON: nothing is compared.");
  await expect(page.locator("#changes")).toBeHidden();
  await page.locator("#before-to-json").click();
  await expect(page).toHaveURL(/\/Tools\/json\/$/);
  await expect(page.getByRole("textbox", { name: "JSON" })).toHaveText('{"a": }');
});

test("a side too large for the JSON app says so, decided once per parse, not per key", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Counts the stringifying of large texts: what deciding "too large for JSON" costs.
  await page.addInitScript(() => {
    const stringify = JSON.stringify;
    const w = window as unknown as { bigStringify: number };
    w.bigStringify = 0;
    JSON.stringify = ((...args: Parameters<typeof stringify>) => {
      const out = stringify(...args);
      if (typeof out === "string" && out.length > 1_000_000) w.bigStringify++;
      return out;
    }) as typeof stringify;
  });
  await openWith(page, { before: "", after: "{}", mode: "json" });
  // 2.4 MB that does not parse: past what the JSON app keeps.
  await drop(page, "#before-editor", [
    { name: "big.json", text: '{"a": [\n' + "1,\n".repeat(800_000) },
  ]);
  await expect(page.locator("#before-note")).toContainText("Not JSON");
  await expect(page.locator("#before-note")).toContainText("Too large to open in JSON");
  await expect(page.locator("#before-to-json")).toBeHidden();
  const count = () =>
    page.evaluate(() => (window as unknown as { bigStringify: number }).bigStringify);
  const start = await count();
  await side(page, "Before").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("12345");
  await page.waitForTimeout(800);
  await expect(page.locator("#before-note")).toContainText("Too large to open in JSON");
  // One parse after the pause, not one per key.
  expect((await count()) - start).toBeLessThanOrEqual(1);
});

test("almost JSON is compared, and its heading says so", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWith(page, {
    before: '{\n  // note\n  "a": 1.0,\n  "id": 1, "id": 2,\n}',
    after: '{"a": 1, "id": 2}',
    mode: "json",
  });
  await expect(page.locator("#before-note")).toContainText(
    "Almost JSON: 1 comment, 1 trailing comma"
  );
  await expect(page.locator("#before-note")).toContainText(
    'Key "id" repeated at line 4; the last one counts'
  );
  await expect(page.locator("#status-text")).toHaveText("No differences in meaning.");
});

test("the header folds into ⋯ by level, one row with no sideways scroll", async ({ page }) => {
  await page.goto("/Tools/diff/");
  for (const width of [1280, 900, 676, 675, 638, 637, 598, 597, 490, 489, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const fit = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
      const shown = (sel: string) =>
        getComputedStyle(document.querySelector(sel)!).display !== "none";
      const inRow = (sel: string) =>
        getComputedStyle(document.querySelector(sel)!).position !== "absolute";
      return {
        page: document.documentElement.scrollWidth <= innerWidth,
        header: header.scrollWidth <= header.clientWidth && header.offsetHeight < 60,
        tools: inRow(".ui-home-label"),
        name: inRow(".ui-app-name"),
        view: shown("#view-btn"),
        modes: shown(".diff-modes"),
        more: shown("#more-btn"),
      };
    });
    expect(fit, `at ${width}px`).toEqual({
      page: true,
      header: true,
      tools: width >= 676,
      name: width >= 638,
      view: width >= 598,
      modes: width >= 490,
      more: width < 598,
    });
    await expect(page.locator("#theme-toggle")).toBeVisible();
    await expect(page.locator("#help-toggle")).toBeVisible();
    await expect(page.locator("#next")).toBeVisible();
  }
  // On a phone "⋯" holds the modes, the view, Swap and the settings.
  await page.setViewportSize({ width: 360, height: 700 });
  await page.locator("#more-btn").click();
  const more = page.locator("#more-menu");
  await expect(more.getByRole("radio", { name: "JSON", exact: true })).toBeVisible();
  await expect(more.getByRole("radio", { name: "Unified" })).toBeVisible();
  await expect(more.getByRole("switch", { name: "Wrap long lines" })).toBeVisible();
  await more.getByRole("radio", { name: "JSON", exact: true }).click();
  await expect(page.locator("#main")).toHaveAttribute("data-mode", "json");
  // Escape closes a menu and returns to its button.
  await page.locator("#more-btn").click();
  await page.keyboard.press("Escape");
  await expect(more).toBeHidden();
  await expect(page.locator("#more-btn")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Diff has no automated WCAG A/AA violations in either theme", async ({ page }) => {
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
  await page.setViewportSize({ width: 1280, height: 800 });
  const before = lines(30);
  await openWith(page, {
    before: '{\n  "name": "a",\n  "size": 12\n}\n' + before,
    after: '{\n  "name": "a",\n  "size": 16\n}\n' + before.replace("line 20", "line twenty"),
  });
  await scan("side by side");
  await page.locator("#view-btn").click();
  await page.locator("#view-menu").getByRole("radio", { name: "Unified" }).click();
  await scan("unified");
  await openWith(page, { before: '{"a": 1, "b": 2}', after: '{"a": 2, "c": 3}', mode: "json" });
  await scan("JSON mode");
});
