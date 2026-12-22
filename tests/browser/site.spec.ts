/** What every app keeps to: tooltips, the undo bar, and buttons that stay put under the pointer. */
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { openNotes } from "./notes-page.js";
import { APPS } from "../../packages/catalog/src/index.js";

const box = async (target: Locator) => (await target.boundingBox())!;
const phone = { width: 360, height: 740 };
/** Two quick taps on the same spot, whatever is there for the second. */
async function pressTwice(page: Page, target: Locator) {
  const at = await box(target);
  await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
}

test("every icon button says what it does in a tooltip", async ({ page }) => {
  for (const { slug } of APPS) {
    await page.goto(`/Tools/${slug}/`);
    await expect(page.locator("[data-tools-header]")).toBeVisible();
    const bare = await page
      .locator(".ui-icon-btn:not([title]), .ui-icon-btn[title='']")
      .evaluateAll((all) => all.map((b) => b.id || b.outerHTML.slice(0, 120)));
    expect(bare, slug).toEqual([]);
  }
});

test("the index's pictures load through the service worker", async ({ page }) => {
  await page.goto("/Tools/diff/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/Tools/");
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const pictures = await page.evaluate(() =>
    Promise.all(
      [...document.images].map(async (img) => {
        img.loading = "eager";
        if (!img.complete) await new Promise((done) => (img.onload = img.onerror = done));
        return { src: img.src, loaded: img.naturalWidth > 0 };
      })
    )
  );
  expect(pictures.length).toBeGreaterThan(0);
  expect(pictures.filter((picture) => !picture.loaded)).toEqual([]);
});

test("Time's Remove can be undone, and a double-click removes one person", async ({ page }) => {
  await page.goto("/Tools/time/");
  const names = page.locator(".time-person-name");
  await pressTwice(page, page.getByRole("button", { name: "Remove Alex" }));
  await expect(names).toHaveText(["Sam"]);
  await expect(page.locator(".ui-undo")).toContainText("Removed Alex");
  await page.keyboard.press("Control+z");
  await expect(names).toHaveText(["Alex", "Sam"]);
  await expect(page.locator(".ui-undo")).toHaveCount(0);
  await page.reload();
  await expect(names).toHaveText(["Alex", "Sam"]);

  // Windows too, back in their place.
  const alex = page.locator(".time-person-box").first();
  await alex.getByRole("button", { name: "Remove window" }).first().click();
  await expect(alex.locator(".time-window")).toHaveCount(0);
  await page.locator(".ui-undo").getByRole("button", { name: "Undo" }).click();
  await expect(alex.locator(".time-window")).toHaveCount(1);
});

test("Time's + Window stays in place as it adds", async ({ page }) => {
  await page.goto("/Tools/time/");
  const alex = page.locator(".time-person-box").first();
  const add = alex.locator('[data-action="add-window"]');
  const before = await box(add);
  await pressTwice(page, add);
  await expect(alex.locator(".time-window")).toHaveCount(3);
  expect(await box(add)).toEqual(before);
});

test("Clear can be undone in Magnet, Codes and Time, until something is typed", async ({
  page,
}) => {
  const undo = page.locator(".ui-undo").getByRole("button", { name: "Undo" });
  for (const [app, field, clear, typed] of [
    ["magnet", "#input", "#input-clear", "c12fe1c06bba254a9dc9f519b335aa7c1367a88a"],
    ["codes", "#link-url", "#clear", "https://example.com/mine"],
    ["time", "#input", "#input-clear", "1760264100"],
  ] as const) {
    await page.goto(`/Tools/${app}/`);
    if (app === "time") await page.locator('[data-view="convert"]').click();
    const input = page.locator(field);
    await input.fill(typed);
    await page.locator(clear).click();
    await expect(input).toHaveValue("");
    await page.keyboard.press("Control+z");
    await expect(input).toHaveValue(typed);
    await page.locator(clear).click();
    await undo.click();
    await expect(input).toHaveValue(typed);
    await page.locator(clear).click();
    await input.fill("x");
    await expect(undo, app).toHaveCount(0);
  }
});

test("Magnet's Undo brings back fields edited by hand, and Batch's its lines", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  await page.locator("#input").fill("c12fe1c06bba254a9dc9f519b335aa7c1367a88a");
  await expect(page.locator("#f-v1")).not.toHaveValue("");
  await page.locator("#f-name").fill("Mine");
  await page.locator("#input-clear").click();
  await expect(page.locator("#f-name")).toHaveValue("");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#f-name")).toHaveValue("Mine");
  await expect(page.locator("#link")).toHaveValue(/dn=Mine/);
  await page.locator('[data-view="batch"]').click();
  await page.locator("#batch-input").fill("one\ntwo");
  await page.locator("#batch-clear").click();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#batch-input")).toHaveValue("one\ntwo");
});

test("Codes opens on an example that does not warn about itself", async ({ page }) => {
  await page.goto("/Tools/codes/");
  await expect(page.locator("#preview > svg")).toBeVisible();
  await expect(page.locator("#warnings li")).toHaveCount(0);
});

test("on a phone, a double tap on Notes' List or New note does one thing", async ({ page }) => {
  await page.setViewportSize(phone);
  await openNotes(page);
  const body = page.locator("body");
  await pressTwice(page, page.locator("#new-button"));
  await expect(body).toHaveAttribute("data-screen", "note");
  await page.locator("#note-title").fill("One");
  await pressTwice(page, page.locator("#list-button"));
  await expect(body).not.toHaveAttribute("data-screen", "note");
  await expect(page.locator(".notes-row")).toHaveCount(1);
});

test("Password's Copied leaves every row as tall as it was; Spell is as tall as Copy", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "clipboard", {
      configurable: true,
      get: () => ({ writeText: async () => {} }),
    })
  );
  await page.setViewportSize(phone);
  await page.goto("/Tools/password/");
  await page.locator("#mode-select").selectOption("passphrase");
  const rows = page.locator(".password-item");
  await expect(rows).toHaveCount(5);
  const tall = () => rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().height));
  const copy = page.getByRole("button", { name: "Copy result 1" });
  const spell = page.getByRole("button", { name: "Spell result 1" });
  expect((await box(spell)).height).toBe((await box(copy)).height);
  const before = await tall();
  await copy.click();
  await expect(page.locator(".password-row-message").first()).toHaveText("Copied");
  expect(await tall()).toEqual(before);
});

test("on a phone, JSON's Format bar sits above the text, not over it", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/Tools/json/");
  const bar = await box(page.locator(".view-tools"));
  const line = await box(page.locator(".cm-line").first());
  expect(bar.y + bar.height).toBeLessThanOrEqual(line.y);
});

test("JWT writes a claim's date year first, in any language", async ({ page }) => {
  await page.goto("/Tools/jwt/");
  await expect(page.locator("#payload-editor .cm-note", { hasText: "Issued at" })).toContainText(
    /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/
  );
});

test("SVG asks in the site's own dialog before deleting a document", async ({ page }) => {
  await page.goto("/Tools/svg/");
  const rows = page.locator("[data-doc-id]");
  await page.locator("#menu-document-btn").click();
  // The examples are stored, then listed all at once.
  await expect(rows.nth(1)).toBeVisible();
  const count = await rows.count();
  await rows.nth(1).locator("[data-doc-delete]").click();
  const dialog = page.locator("dialog.ui-dialog");
  await expect(dialog).toContainText("This cannot be undone.");
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(count);
  await rows.nth(1).locator("[data-doc-delete]").click();
  // The dialog opens once the document has been read.
  await expect(dialog.getByRole("button", { name: "Delete" })).toBeFocused();
  // The drawing's own shortcuts are off meanwhile: Space presses the button.
  await page.keyboard.press("Space");
  await expect(dialog).toHaveCount(0);
  await expect(rows).toHaveCount(count - 1);
});

test("every page runs under a policy it keeps to, which stops another site's script and requests", async ({
  page,
}) => {
  // Every app in turn, each until its network is quiet.
  test.slow();
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { blockedByPolicy: seen });
    document.addEventListener("securitypolicyviolation", (e) =>
      seen.push(`${e.effectiveDirective} ${e.blockedURI}`)
    );
  });
  const blocked = () =>
    page.evaluate(() => (window as unknown as { blockedByPolicy: string[] }).blockedByPolicy);
  for (const path of ["", ...APPS.map((app) => `${app.slug}/`)]) {
    await page.goto(`/Tools/${path}`, { waitUntil: "networkidle" });
    expect(await blocked(), path).toEqual([]);
    await page.evaluate(async () => {
      const outside = document.createElement("script");
      outside.src = "https://example.invalid/a.js";
      const inline = document.createElement("script");
      inline.textContent = "window.ranInline = true";
      document.head.append(outside, inline);
      await fetch("https://example.invalid/collect").catch(() => {});
    });
    await expect
      .poll(async () => (await blocked()).toSorted(), { message: path })
      .toEqual([
        "connect-src https://example.invalid/collect",
        "script-src-elem https://example.invalid/a.js",
        "script-src-elem inline",
      ]);
    expect(await page.evaluate(() => "ranInline" in window), path).toBe(false);
  }
});
