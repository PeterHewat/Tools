import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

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

/** The open note's text, by the editor's accessible name (the note's title). */
const noteText = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

test("a new note is saved, listed and opens again after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await expect(page.locator("#list-empty")).toContainText("No notes yet.");
  await expect(page.locator("#list-footer")).toHaveText("Never exported");

  await page.locator("#new-button").click();
  await expect(page.locator("#view-edit")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#note-title")).toBeFocused();
  await page.keyboard.type("Shopping");
  await page.keyboard.press("Enter");
  await expect(noteText(page, "Shopping")).toBeFocused();
  await page.keyboard.type("- milk\n");
  await page.keyboard.type("eggs");
  await expect(page.locator("#save-state")).toHaveText("Saved");
  await expect(page.locator("#status-count")).toHaveText("2 words · 13 characters");

  const row = page.locator(".notes-row");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".notes-row-title")).toHaveText("Shopping");
  await expect(row).toHaveAttribute("aria-current", "true");

  await page.reload();
  await expect(row).toHaveCount(1);
  await expect(row.locator(".notes-row-title")).toHaveText("Shopping");
  await expect(row.locator(".notes-row-snippet")).toHaveText("- milk");
  await expect(page.locator("#note-title")).toHaveValue("Shopping");
  await expect(noteText(page, "Shopping")).toHaveText("- milk- eggs");
  await expect(page.locator("#save-state")).toHaveText("Saved");
});
