/** Conversions, dates and the undo bar giving back what was there. */
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const undo = (page: Page) => page.locator(".ui-undo").getByRole("button", { name: "Undo" });

async function openJson(page: Page, name: string, buffer: Buffer) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.locator("#open").click(),
  ]);
  await chooser.setFiles({ name, mimeType: "application/json", buffer });
}

test("invisible characters in Codec stay marked after a change above them", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/Tools/codec/");
  const text = page.locator("#text .cm-content");
  await text.click();
  await page.keyboard.press("ControlOrMeta+a");
  // Not a NUL, which Firefox drops from typed text.
  await page.keyboard.insertText(`${"line\n".repeat(400)}a\u200bb`);
  await expect(page.locator("#text .cm-specialChar")).toHaveCount(1);
  // The caret is at the end, in view; the first line is far above it.
  await page.evaluate(() => {
    const content = document.querySelector("#text .cm-content") as unknown as {
      cmTile?: { root?: { view?: unknown }; view?: unknown };
      cmView?: { view?: unknown };
    };
    const view = (content.cmTile?.view ?? content.cmTile?.root?.view ?? content.cmView?.view) as {
      dispatch(spec: unknown): void;
    };
    view.dispatch({ changes: { from: 0, to: 5 } });
  });
  await expect(page.locator("#text .cm-line", { hasText: "U+200B" })).toHaveText("aU+200Bb");
  expect(errors).toEqual([]);
});

test("JSON: a word JavaScript knows is not a value, and Find in CSV selects what it found", async ({
  page,
}) => {
  await page.goto("/Tools/json/");
  await openJson(page, "bad.json", Buffer.from('{"a": toString}'));
  await expect(page.locator("#status")).toContainText("Unknown word");

  await openJson(page, "rows.json", Buffer.from('[{"a":1},{"a":2},{"a":"needle"}]'));
  await page.locator('[data-view="csv"]').click();
  await page.locator("#find-open").click();
  await page.locator("#find-input").fill("needle");
  await page.locator("#find-input").press("Enter");
  await expect(page.locator("#export .cm-find-current")).toHaveText("needle");
});

test("JSON: opening a file can be undone, and one that is not UTF-8 is refused", async ({
  page,
}) => {
  await page.goto("/Tools/json/");
  await openJson(page, "one.json", Buffer.from('{"one": 1}'));
  await openJson(page, "two.json", Buffer.from('{"two": 2}'));
  await expect(page.locator("#code")).toContainText("two");
  await undo(page).click();
  await expect(page.locator("#code")).toContainText("one");
  await openJson(page, "latin.json", Buffer.from([0x22, 0xe9, 0x22]));
  await expect(page.getByRole("dialog")).toContainText("not UTF-8");
  await page.getByRole("dialog").getByRole("button").click();
  await expect(page.locator("#code")).toContainText("one");
});

test("JSON: the first switch to YAML on a large file draws only the lines in sight", async ({
  page,
}) => {
  await page.goto("/Tools/json/");
  const rows = Array.from({ length: 40_000 }, (_, id) => ({ id, name: `n${id}` }));
  await openJson(page, "big.json", Buffer.from(JSON.stringify(rows)));
  await expect(page.locator("#status")).toContainText("Valid JSON");
  const ms = await page.evaluate(() => {
    const start = performance.now();
    document.querySelector<HTMLElement>('[data-view="yaml"]')!.click();
    return performance.now() - start;
  });
  expect(ms).toBeLessThan(2000);
  expect(await page.locator("#export .cm-line").count()).toBeLessThan(400);
});

test("Codes: an unusable end is said, dates show whole, and Reset design has Undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/Tools/codes/");
  await page.locator('[data-type="event"]').click();
  await page.locator("#ev-title").fill("Launch");
  await page.locator("#ev-start-date").fill("2026-12-20");
  await page.locator("#ev-start-time").fill("10:00");
  await expect(page.locator("#status")).toContainText("QR version");
  await page.locator("#ev-end-date").fill("2026-02-30");
  await page.locator("#ev-end-time").fill("11:00");
  await expect(page.locator("#status")).toContainText("end date and time");
  expect(
    await page
      .locator("#ev-start-date")
      .evaluate((field) => field.scrollWidth <= field.clientWidth && field.clientWidth > 80)
  ).toBe(true);

  const logo = await page.locator("#logo").inputValue();
  const shape = await page.locator("#module-shape").inputValue();
  await page.locator("#reset-design").click();
  await expect(page.locator("#logo")).toHaveValue("none");
  await undo(page).click();
  await expect(page.locator("#logo")).toHaveValue(logo);
  await expect(page.locator("#module-shape")).toHaveValue(shape);
});

test("Time: the call's day is its own, and Undo in Convert brings back the instant", async ({
  page,
}) => {
  await page.goto("/Tools/time/");
  await page.locator('[data-view="meet"]').click();
  const zone = page.locator("#picked-zone");
  await expect(page.locator(".time-suggestion").first()).toBeAttached();
  const day = await zone.textContent();
  await page.locator("#day-next").click();
  await expect(zone).toHaveText(day!);

  await page.locator('[data-view="convert"]').click();
  await page.locator("#input").fill("1760264100");
  const utc = page.locator("#results .time-result", { hasText: "Unix milliseconds" });
  await expect(utc).toContainText("1760264100000");
  await page.locator("#input-clear").click();
  await page.locator('[data-unit="ms"]').click();
  // From another view: it opens the one it changes.
  await page.locator('[data-view="meet"]').click();
  await undo(page).click();
  await expect(page.locator("#input")).toBeVisible();
  await expect(utc).toContainText("1760264100000");
});

test("Time keeps as many people as a reload does, and says so at the limit", async ({ page }) => {
  await page.goto("/Tools/time/");
  for (let i = 0; i < 18; i++) await page.locator("#add-person").click();
  await expect(page.locator("#people-note")).toHaveText("20 people");
  await page.locator("#add-person").click();
  await expect(page.locator("#people-note")).toContainText("up to 20 people");
  await expect(page.locator(".time-person-box")).toHaveCount(20);
});

test("the undo bar gives focus back to where it was once dismissed by key", async ({ page }) => {
  await page.goto("/Tools/codes/");
  await page.locator('[data-type="text"]').click();
  await page.locator("#text-content").fill("hello");
  await page.locator("#clear").click();
  await expect(page.locator("#text-content")).toBeFocused();
  // The last step by key: focus moved only by a script does not show in Firefox.
  await undo(page).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".ui-undo").getByRole("button", { name: "Dismiss" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".ui-undo")).toHaveCount(0);
  await expect(page.locator("#text-content")).toBeFocused();
});
