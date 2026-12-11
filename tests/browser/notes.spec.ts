import { readFile } from "node:fs/promises";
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

/** Makes a note with New note: its title, Enter, its text; resolves once it is saved. */
async function addNote(page: Page, title: string, text: string) {
  await page.locator("#new-button").click();
  await expect(page.locator("#note-title")).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
  await page.keyboard.type(text);
  await expect(page.locator("#save-state")).toHaveText("Saved");
}

/** Every note as IndexedDB holds it, sorted by title. */
const storedNotes = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<
        { id: string; title: string; text: string; created: number; updated: number; rev: number }[]
      >((resolve, reject) => {
        const open = indexedDB.open("tools-notes");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("notes").objectStore("notes").getAll();
          get.onsuccess = () => {
            open.result.close();
            resolve(
              get.result
                .map((r: { note: never }) => r.note)
                .sort((a: { title: string }, b: { title: string }) =>
                  a.title.localeCompare(b.title)
                )
            );
          };
        };
      })
  );

const rowTitles = (page: Page) => page.locator(".notes-row .notes-row-title");

test("Delete moves to the next note, and Undo puts the same note back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Shopping", "milk");
  await addNote(page, "Errands", "post");
  await page.locator(".notes-row", { hasText: "Shopping" }).click();
  await expect(page.locator("#note-title")).toHaveValue("Shopping");
  const before = (await storedNotes(page)).find((n) => n.title === "Shopping");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  await expect(page.locator("#bar")).toContainText("Deleted “Shopping”");
  await expect(rowTitles(page)).toHaveText(["Errands"]);
  await expect(page.locator("#note-title")).toHaveValue("Errands");
  expect((await storedNotes(page)).map((n) => n.title)).toEqual(["Errands"]);

  await page.locator("#bar").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#bar")).toBeHidden();
  // Its dates came back too, so it sorts below the note changed since.
  await expect(rowTitles(page)).toHaveText(["Errands", "Shopping"]);
  await expect(page.locator("#note-title")).toHaveValue("Shopping");
  await expect(noteText(page, "Shopping")).toHaveText("milk");
  expect((await storedNotes(page)).find((n) => n.title === "Shopping")).toEqual(before!);
});

test("Export all downloads a zip, and importing it adds copies", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Shopping", "milk");
  await addNote(page, "Errands", "post");

  await page.locator("#notes-menu-button").click();
  const downloading = page.waitForEvent("download");
  await page.locator("#export-item").click();
  const download = await downloading;
  const name = download.suggestedFilename();
  expect(name).toMatch(/^notes-\d{4}-\d{2}-\d{2}\.zip$/);
  await expect(page.locator("#list-footer")).toHaveText(`Last export ${name.slice(6, 16)}`);

  const buffer = await readFile(await download.path());
  await page.locator("#notes-menu-button").click();
  const choosing = page.waitForEvent("filechooser");
  await page.locator("#import-item").click();
  await (await choosing).setFiles({ name, mimeType: "application/zip", buffer });
  await expect(page.locator("#bar")).toHaveText("Added 2 notes.");
  await expect(rowTitles(page)).toHaveCount(4);
  const titles = (await storedNotes(page)).map((n) => n.title);
  expect(titles).toEqual(["Errands", "Errands", "Shopping", "Shopping"]);
  // The first note added opens.
  await expect(page.locator("#note-title")).toHaveValue(/^(Shopping|Errands)$/);
});

test("two tabs on one note: following, then the conflict bar and each choice", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Plan", "base");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await other.clock.install();
  await other.goto("/Tools/notes/");
  await expect(noteText(other, "Plan")).toHaveText("base");
  // Time stands still in the other tab, so its edits wait unsaved until it is asked to save.
  await other.clock.pauseAt(Date.now() + 60_000);

  // No edits there: it follows.
  await noteText(page, "Plan").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(noteText(other, "Plan")).toHaveText("base!");

  const bar = other.locator("#bar");
  /** Edits in both tabs; this one saves first, so the other is refused. */
  async function clash(mine: string, theirs: string) {
    await noteText(other, "Plan").click();
    await other.keyboard.press("ControlOrMeta+End");
    await other.keyboard.type(theirs);
    await noteText(page, "Plan").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(mine);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator("#save-state")).toHaveText("Saved");
    await expect(bar).toContainText("Changed in another tab");
    await expect(other.locator("#save-state")).toHaveText("Not saved");
  }

  await clash("A1", "B1");
  // Delete while the bar waits deletes nothing; the bar takes focus.
  await other.locator("#note-menu-button").click();
  await other.locator("#delete-item").click();
  await expect(bar.getByRole("button", { name: "Keep mine" })).toBeFocused();
  await expect(bar).toContainText("Changed in another tab");
  await expect(rowTitles(other)).toHaveText(["Plan"]);
  expect((await storedNotes(page)).map((n) => n.text)).toEqual(["base!A1"]);
  await bar.getByRole("button", { name: "Keep mine" }).click();
  await expect(bar).toBeHidden();
  await expect(other.locator("#save-state")).toHaveText("Saved");
  await expect(noteText(page, "Plan")).toHaveText("base!B1");

  await clash("A2", "B2");
  await bar.getByRole("button", { name: "Use theirs" }).click();
  await expect(bar).toBeHidden();
  await expect(noteText(other, "Plan")).toHaveText("base!B1A2");
  await expect(other.locator("#save-state")).toHaveText("Saved");

  await clash("A3", "B3");
  await bar.getByRole("button", { name: "Save mine as a copy" }).click();
  await expect(bar).toBeHidden();
  await expect(noteText(other, "Plan")).toHaveText("base!B1A2A3");
  await expect(rowTitles(other)).toContainText(["Plan (copy)"]);
  await expect(rowTitles(page)).toContainText(["Plan (copy)"]);
  const copy = (await storedNotes(page)).find((n) => n.title === "Plan (copy)");
  expect(copy?.text).toBe("base!B1A2B3");
  await other.close();
});

test("a note deleted in another tab can be kept", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Gone", "still here");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await other.goto("/Tools/notes/");
  await expect(noteText(other, "Gone")).toHaveText("still here");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  await expect(page.locator(".notes-row")).toHaveCount(0);

  const bar = other.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await bar.getByRole("button", { name: "Keep it" }).click();
  await expect(bar).toBeHidden();
  await expect(other.locator("#save-state")).toHaveText("Saved");
  await expect(rowTitles(page)).toHaveText(["Gone"]);
  expect((await storedNotes(page)).map((n) => n.text)).toEqual(["still here"]);
  await other.close();
});

test("text typed just before a reload is there after it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Draft", "first");
  await page.keyboard.type(" second");
  await page.reload();
  await expect(noteText(page, "Draft")).toHaveText("first second");
  await expect(page.locator("#save-state")).toHaveText("Saved");
  await expect(page.locator("#bar")).toBeHidden();
  expect((await storedNotes(page))[0].text).toBe("first second");
});

test("a deleted note kept by a third tab turns the bar into a conflict, never overwritten", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/Tools/notes/");
  await addNote(page, "Gone", "base");

  const editing = await context.newPage();
  await editing.setViewportSize({ width: 1280, height: 800 });
  await editing.clock.install();
  await editing.goto("/Tools/notes/");
  await expect(noteText(editing, "Gone")).toHaveText("base");
  await editing.clock.pauseAt(Date.now() + 60_000);
  const keeping = await context.newPage();
  await keeping.setViewportSize({ width: 1280, height: 800 });
  await keeping.goto("/Tools/notes/");
  await expect(noteText(keeping, "Gone")).toHaveText("base");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  const bar = editing.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await expect(keeping.locator("#bar")).toContainText("Deleted in another tab");
  // Edits in one tab while the note is gone; another keeps it, so it is back at a newer rev.
  await noteText(editing, "Gone").click();
  await editing.keyboard.press("ControlOrMeta+End");
  await editing.keyboard.type(" mine");
  await keeping.locator("#bar").getByRole("button", { name: "Keep it" }).click();
  await expect(keeping.locator("#save-state")).toHaveText("Saved");

  await expect(bar).toContainText("Changed in another tab");
  await expect(bar.getByRole("button", { name: "Keep it" })).toHaveCount(0);
  await expect(editing.locator("#save-state")).toHaveText("Not saved");
  const [kept] = await storedNotes(page);
  expect(kept.text).toBe("base");
  expect(kept.rev).toBeGreaterThan(1);
  await keeping.close();
  await editing.close();
});
