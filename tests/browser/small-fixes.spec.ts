/** Focus, taps and shortcuts that went to the wrong place, and small things that were dropped. */
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openNotes } from "./notes-page.js";

const errorLists = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  errorLists.set(page, errors);
});
test.afterEach(({ page }) => {
  expect(errorLists.get(page)).toEqual([]);
});

test("Password's modes sit right after its name, as other apps' views do", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/password/");
  const modes = page.locator(".ui-header .ui-seg").first();
  const name = page.locator(".ui-app-name");
  const [a, b] = [await name.boundingBox(), await modes.boundingBox()];
  expect(b!.x - (a!.x + a!.width)).toBeLessThan(40);
});

test("a blocked copy says so on a line of its own, off the password", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", {
      configurable: true,
      get: () => ({ writeText: () => Promise.reject(new Error("Denied")) }),
    });
    document.execCommand = () => false;
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/Tools/password/");
  const item = page.locator("#results .password-item").first();
  await item.getByRole("button", { name: "Copy result 1" }).click();
  const message = item.locator(".password-row-message");
  await expect(message).toHaveText("Copy blocked: the text is selected.");
  const [text, said] = [
    await item.locator(".password-value").boundingBox(),
    await message.boundingBox(),
  ];
  expect(said!.y).toBeGreaterThanOrEqual(text!.y + text!.height);
});

// ---------- Tasks ----------

const row = (page: Page, title: string) =>
  page
    .locator(".tasks-row")
    .filter({ has: page.locator(".tasks-text", { hasText: new RegExp(`^${title}$`) }) });

async function addTasks(page: Page, ...names: string[]) {
  for (const name of names) {
    await page.locator("#add-input").fill(name);
    await page.locator("#add-input").press("Enter");
    await expect(row(page, name)).toHaveCount(1);
  }
  await page.locator("#add-input").blur();
}

test("a double tap on a tick box, with a task open above, ticks that task only", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf");
  await row(page, "Alpha").locator(".tasks-title").click();
  const box = await row(page, "Bravo").locator(".tasks-tick").boundingBox();
  const [x, y] = [box!.x + box!.width / 2, box!.y + box!.height / 2];
  await page.mouse.click(x, y);
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(page.locator('.tasks-tick[aria-checked="true"]')).toHaveCount(1);
  await expect(row(page, "Bravo").locator(".tasks-tick")).toHaveAttribute("aria-checked", "true");
});

test("opening a task leaves it where it was when one above was just ticked", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo", "Charlie");
  const before = await row(page, "Charlie").boundingBox();
  await row(page, "Alpha").locator(".tasks-tick").click();
  await expect(row(page, "Alpha")).toHaveAttribute("data-done", "");
  await row(page, "Charlie").locator(".tasks-title").click();
  await expect(page.locator(".tasks-editor")).toBeVisible();
  const after = await page.locator("[data-editing]").boundingBox();
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1);
  await page.locator(".tasks-editor-title").press("Escape");
  // Closed: the ticked one goes to Done.
  await expect(page.locator('.tasks-list[aria-label="To do"] .tasks-row')).toHaveCount(2);
});

test("a step typed in Needs and left is added; part of a task's title is not", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo");
  await row(page, "Bravo").locator(".tasks-title").click();
  const needs = page.locator(".tasks-editor-needs textarea");
  const chips = page.locator(".tasks-editor-needs .tasks-editor-link-name");
  await needs.fill("Alp");
  await page.locator(".tasks-editor-note").click();
  await expect(chips).toHaveCount(0);
  await needs.fill("alpha");
  await page.locator(".tasks-editor-note").click();
  await expect(chips).toHaveText(["Alpha"]);
  await needs.fill("Buy paint");
  await page.locator("[data-editing] .tasks-open").click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(row(page, "Buy paint")).toHaveCount(1);
  await expect(page.locator(".tasks-needs")).toContainText("Buy paint");
});

test("removing a chip, and choosing a tag to filter by, keep focus in place", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha");
  await row(page, "Alpha").locator(".tasks-title").click();
  const field = page.locator(".tasks-editor-tags textarea");
  for (const tag of ["one", "two"]) {
    await field.fill(tag);
    await field.press("Enter");
  }
  const remove = (tag: string) => page.getByRole("button", { name: `Remove tag ${tag}` });
  await remove("one").focus();
  await page.keyboard.press("Enter");
  await expect(remove("one")).toHaveCount(0);
  await expect(remove("two")).toBeFocused();

  await page.locator("[data-editing] .tasks-open").click();
  await page.locator("#tags-button").click();
  const item = page.locator("#tags-menu").getByRole("checkbox", { name: "two" });
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(item).toHaveAttribute("aria-checked", "true");
  await expect(item).toBeFocused();
});

test("selecting a title with a drag that ends outside the task keeps it open", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha");
  await row(page, "Alpha").locator(".tasks-title").click();
  const title = await page.locator(".tasks-editor-title").boundingBox();
  await page.mouse.move(title!.x + 30, title!.y + title!.height / 2);
  await page.mouse.down();
  await page.mouse.move(title!.x + 30, title!.y + 400, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".tasks-editor")).toBeVisible();
  await page.mouse.click(title!.x + 30, title!.y + 400);
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
});

test("an open task deleted in another tab says so, and both tabs keep their own folds", async ({
  context,
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo");
  await row(page, "Bravo").locator(".tasks-tick").click();
  await expect(row(page, "Bravo")).toHaveAttribute("data-done", "");
  await page.reload();
  const other = await context.newPage();
  await other.goto("/Tools/tasks/");
  await page.locator('[data-focus="fold:done"]').click();
  await other.locator('[data-focus="fold:ready"]').click();
  const stored = await page.evaluate(() => localStorage.getItem("tools.tasks.prefs"));
  expect(Object.values(JSON.parse(stored!).unfolded)).toEqual([
    { ready: false, blocked: false, done: true },
  ]);

  await row(page, "Alpha").locator(".tasks-title").click();
  await other.locator('[data-focus="fold:ready"]').click();
  await row(other, "Alpha").locator(".tasks-title").click();
  await other.getByRole("button", { name: "Delete task" }).click();
  await other.locator("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(page.locator("#alert-text")).toHaveText(
    "“Alpha” was deleted in another tab, so it closed here."
  );
});

// ---------- Notes ----------

async function importNote(page: Page, title: string, text: string) {
  await page.locator("#notes-menu-button").click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.locator("#import-item").click(),
  ]);
  await chooser.setFiles({
    name: `${title}.md`,
    mimeType: "text/markdown",
    buffer: Buffer.from(text),
  });
  await expect(page.locator("#note-title")).toHaveValue(title);
}

test("ticking in a scrolled preview leaves it where it is, with the box focused", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openNotes(page);
  await importNote(
    page,
    "Long",
    Array.from({ length: 80 }, (_, i) => `Paragraph ${i}\n`).join("\n") + "\n- [ ] last\n"
  );
  await page.locator("#view-split").click();
  const box = page.getByRole("checkbox", { name: "last" });
  await box.scrollIntoViewIfNeeded();
  await box.focus();
  const preview = page.locator(".notes-preview");
  const before = await preview.evaluate((e) => e.scrollTop);
  expect(before).toBeGreaterThan(100);
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await expect(box).toBeFocused();
  expect(Math.abs((await preview.evaluate((e) => e.scrollTop)) - before)).toBeLessThanOrEqual(2);
});

test("Notes: text reads in its own direction, and deleting the last note leaves focus on New note", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await importNote(page, "Mixed", "שלום עולם\n\nHello world");
  await page.locator("#view-split").click();
  const direction = (selector: string, text: string) =>
    page
      .locator(selector, { hasText: text })
      .first()
      .evaluate((e) => getComputedStyle(e).direction);
  expect(await direction(".notes-preview p", "שלום")).toBe("rtl");
  expect(await direction(".notes-preview p", "Hello")).toBe("ltr");
  // The caret keys in the editor follow the line too: Home is at its right.
  const line = page.locator("#editor .cm-line", { hasText: "שלום" });
  expect(await line.evaluate((e) => getComputedStyle(e).unicodeBidi)).toBe("plaintext");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  await expect(page.locator("#note-none")).toBeVisible();
  await expect(page.locator("#new-button")).toBeFocused();
});

test("Notes on a phone goes through its header in the order shown", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openNotes(page);
  await importNote(page, "One", "text");
  const order = () =>
    page
      .locator(".notes-header > *")
      .evaluateAll((all) =>
        all
          .filter((e) => e.getClientRects().length)
          .map((e) => Math.round(e.getBoundingClientRect().left))
      );
  const lefts = await order();
  expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await order()).length).toBeGreaterThan(2);
  const wide = await order();
  expect(wide).toEqual([...wide].sort((a, b) => a - b));
});

// ---------- Time, JWT, Diff ----------

test("Time: a double-click unpins one zone, Undo puts it back, and focus stays", async ({
  page,
}) => {
  await page.goto("/Tools/time/");
  await page.locator('[data-view="convert"]').click();
  const pins = page.locator("[data-unpin]");
  await expect(pins.first()).toBeVisible();
  const total = await pins.count();
  expect(total).toBeGreaterThan(1);
  await pins.first().dblclick();
  await expect(pins).toHaveCount(total - 1);
  await expect(pins.first()).toBeFocused();
  await page.locator(".ui-undo").getByRole("button", { name: "Undo" }).click();
  await expect(pins).toHaveCount(total);
});

test("Time: choosing seconds leaves a label with the same digits alone", async ({ page }) => {
  await page.goto("/Tools/time/");
  await page.locator('[data-view="convert"]').click();
  await page.locator("#input").fill("t1760264100: 1760264100");
  await page.locator('[data-unit="ms"]').click();
  await expect(page.locator("#input")).toHaveValue("t1760264100: 1760264100000");
});

test("Time: a date already in the list says so, and a long name fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/Tools/time/");
  const person = page.locator(".time-person-box").first();
  await person.locator('[data-action="add-exception"]').click();
  await person.locator('[data-action="add-exception"]').click();
  const dates = person.locator('[data-field="date"]');
  const first = await dates.first().inputValue();
  const second = await dates.nth(1).inputValue();
  await dates.nth(1).fill(first);
  const note = person.locator(".time-exception .ui-note").nth(1);
  await expect(note).toHaveText("This date is already in the list.");
  await dates.nth(1).fill(second);
  await expect(note).toHaveText("Unavailable all day.");

  await person.locator('[data-field="name"]').fill("W".repeat(60));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  ).toBeLessThanOrEqual(0);
});

test("JWT says both that a token is not valid yet and that it has expired", async ({ page }) => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  await page.goto("/Tools/jwt/");
  await page.locator("#token .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(
    `${part({ alg: "HS256", typ: "JWT" })}.${part({ nbf: now + 7200, exp: now - 7200 })}.AAAA`
  );
  await expect(page.locator("#time-state")).toContainText("Not valid for");
  await expect(page.locator("#time-state")).toContainText("Expired");
});

test("Diff: an empty side in JSON mode is not an error", async ({ page }) => {
  await page.goto("/Tools/diff/");
  await page.locator('button[data-mode="json"]').click();
  const before = page.locator("#before-editor .cm-content");
  await before.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText('{"a": 1}');
  const after = page.locator("#after-editor .cm-content");
  await after.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.locator("#status-text")).toHaveText("After is empty: nothing to compare yet.");
  await expect(page.locator("#after-note")).not.toContainText("Not JSON");
});

// ---------- The colour picker and SVG ----------

async function newDrawing(page: Page) {
  await page.goto("/Tools/svg/");
  await page.locator("#menu-document-btn").click();
  await page.locator("#btn-new-doc").click();
}

test("a colour typed in the picker is taken on clicking away, and Esc leaves it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await newDrawing(page);
  const swatch = page.locator("#bg-swatch");
  const colour = () => swatch.evaluate((e) => e.style.getPropertyValue("--c").toLowerCase());
  const hex = page.locator(".color-popover input").first();
  await swatch.click();
  await hex.fill("#12ab34");
  await page.mouse.click(900, 600);
  await expect.poll(colour).toBe("#12ab34");
  await swatch.click();
  await hex.fill("#ff0000");
  await page.keyboard.press("Escape");
  expect(await colour()).toBe("#12ab34");
});

test("SVG fits the artboard beside the docked Document panel", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await newDrawing(page);
  await page.locator("#doc-list").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#btn-zoom-level").click();
  await page.locator('#zoom-menu [data-fit="artboard"]').click();
  const panel = await page.locator("#menu-document").boundingBox();
  const board = await page.locator("#artboard-bg").boundingBox();
  expect(board!.x).toBeGreaterThanOrEqual(panel!.x + panel!.width);
});

test("SVG: shortcuts stay off the drawing under a menu, and Space presses a focused button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await newDrawing(page);
  await page.locator("#menu-document-btn").click();
  await page.locator("#btn-zoom-level").click();
  await page.keyboard.press("r");
  await expect(page.locator('[data-tool="rect"]')).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await expect(page.locator('[data-tool="rect"]')).toHaveAttribute("aria-pressed", "true");

  // Reached with the keyboard, so the browser shows focus on it.
  await page.locator("#btn-help").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator("#btn-help")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#help-panel")).toBeVisible();
});

test("SVG: leaving the window or a pinch keeps the path the pen is drawing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await newDrawing(page);
  await page.locator("#menu-document-btn").click();
  await page.locator('[data-tool="pen"]').click();
  await page.mouse.click(400, 300);
  await page.mouse.click(600, 320);
  await page.evaluate(() => dispatchEvent(new Event("blur")));
  await page.mouse.click(620, 500);
  const shapes = page.locator("#layer-document [data-element-id]:not(.hit-area)");
  await expect(shapes).toHaveCount(1);
  const d = () => shapes.first().getAttribute("d");
  // Drawn on the next frame.
  await expect.poll(async () => (await d())?.split("L").length).toBe(3);
  const three = (await d())!;

  // Two fingers: the first lands as a press on the canvas, the second makes it a pinch.
  await page.evaluate(() => {
    const svg = document.getElementById("viewport-svg")!;
    svg.setPointerCapture = () => {};
    const touch = (type: string, id: number, x: number, y: number) =>
      svg.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: "touch",
          isPrimary: id === 11,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
        })
      );
    touch("pointerdown", 11, 300, 600);
    touch("pointerdown", 12, 500, 600);
    touch("pointerup", 12, 500, 600);
    touch("pointerup", 11, 300, 600);
  });
  await expect.poll(d).toBe(three);
  await page.mouse.click(800, 500);
  await expect.poll(d).not.toBe(three);
  expect(await d()).toContain(three);
  await expect(shapes).toHaveCount(1);
  // Undo steps back one point, and the pen goes on.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(d).toBe(three);
  await page.mouse.click(800, 600);
  await expect.poll(d).not.toBe(three);
  expect(await d()).toContain(three);
  await expect(shapes).toHaveCount(1);
});

test.describe(() => {
  test.use({ hasTouch: true });
  test("SVG on a phone: the bar stands clear of the tools once the panel closes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await newDrawing(page);
    await page.locator("#menu-document-btn").click();
    const tool = page.locator('#tool-bar [data-tool="rect"]');
    await expect(tool).toBeVisible();
    const bar = page.locator("#action-bar");
    if (await bar.isVisible()) {
      const [a, b] = [await bar.boundingBox(), await page.locator("#tool-bar").boundingBox()];
      expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
    }
    await tool.tap();
    await expect(tool).toHaveAttribute("aria-pressed", "true");
  });
});
