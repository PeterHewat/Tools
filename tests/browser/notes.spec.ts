import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { notesStarted, openNotes } from "./notes-page.js";
import { failOnPageErrors } from "./page-errors.js";

failOnPageErrors();

/** The open note's text, by the editor's accessible name (the note's title). */
const noteText = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

test("a new note is saved, listed and opens again after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await expect(page.locator("#list-empty")).toContainText("No notes yet.");
  await expect(page.locator("#list-empty").getByRole("button", { name: "New note" })).toBeVisible();
  await expect(page.locator("#list-empty").getByRole("button", { name: "Import" })).toBeVisible();
  await expect(page.locator("#list-footer")).toHaveText("Never exported");
  await expect(page.locator("#note-none")).toBeVisible();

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

/** Imports one Markdown file through the Notes menu; the note it adds opens. */
async function importNote(page: Page, title: string, text: string) {
  await page.locator("#notes-menu-button").click();
  const choosing = page.waitForEvent("filechooser");
  await page.locator("#import-item").click();
  await (
    await choosing
  ).setFiles({ name: `${title}.md`, mimeType: "text/markdown", buffer: Buffer.from(text) });
  await expect(page.locator("#bar")).toHaveText("Added 1 note.");
  await expect(page.locator("#note-title")).toHaveValue(title);
}

/** Every note as IndexedDB holds it, sorted by title. */
const storedNotes = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<
        {
          id: string;
          title: string;
          text: string;
          created: number;
          updated: number;
          rev: number;
          pinned: boolean;
        }[]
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

test("New note pressed while the notes are still being read opens one once they are", async ({
  page,
  context,
}) => {
  // Another tab keeps the store busy, so reading it waits.
  const other = await context.newPage();
  await openNotes(other);
  await other.evaluate(async () => {
    const opened = indexedDB.open("tools-notes");
    const db = await new Promise<IDBDatabase>((done) => {
      opened.onsuccess = () => done(opened.result);
    });
    const store = db.transaction("notes", "readwrite").objectStore("notes");
    const busy = window as unknown as { busy: boolean };
    busy.busy = true;
    const again = () => {
      if (busy.busy) store.count().onsuccess = again;
    };
    again();
  });
  await page.goto("/Tools/notes/");
  await page.locator("#new-button").click();
  // The app has not started: nothing is open yet.
  await expect(page.locator("#note-title")).not.toHaveClass(/ui-one-line/);
  await other.evaluate(() => {
    (window as unknown as { busy: boolean }).busy = false;
  });
  await notesStarted(page);
  await expect(page.locator("#note-title")).toBeFocused();
  await page.keyboard.type("Early");
  await expect(page.locator("#save-state")).toHaveText("Saved");
});

test("Delete moves to the next note, and Undo puts the same note back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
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

  // From the keyboard: focus goes on to the note put back, not to the page.
  await page.locator("#bar").getByRole("button", { name: "Undo" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#bar")).toBeHidden();
  await expect(noteText(page, "Shopping")).toBeFocused();
  // Its dates came back too, so it sorts below the note changed since.
  await expect(rowTitles(page)).toHaveText(["Errands", "Shopping"]);
  await expect(page.locator("#note-title")).toHaveValue("Shopping");
  await expect(noteText(page, "Shopping")).toHaveText("milk");
  expect((await storedNotes(page)).find((n) => n.title === "Shopping")).toEqual(before!);
});

test("Export all downloads a zip, and importing it adds copies", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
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

test("Export all rescues a first note the store refused", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // The store takes nothing, as when storage is full.
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    };
  });
  await openNotes(page);
  await page.locator("#new-button").click();
  await expect(page.locator("#note-title")).toBeFocused();
  await page.keyboard.type("Rescue");
  await page.keyboard.press("Enter");
  await page.keyboard.type("only here");
  await expect(page.locator("#save-error")).toContainText("Not saved — Storage is full");
  expect(await storedNotes(page)).toEqual([]);

  await page.locator("#notes-menu-button").click();
  await expect(page.locator("#export-item")).toBeEnabled();
  const downloading = page.waitForEvent("download");
  await page.locator("#export-item").click();
  const buffer = await readFile(await (await downloading).path());
  // Short entries are stored, not deflated: the name and the text are in the zip as written.
  expect(buffer.includes("Rescue.md")).toBe(true);
  expect(buffer.includes("only here")).toBe(true);
});

test("two tabs on one note: following, then the conflict bar and each choice", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Plan", "base");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await other.clock.install();
  await openNotes(other);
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
  // Pressed from the keyboard, the button goes with its bar and focus goes on to the note.
  await other.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(noteText(other, "Plan")).toBeFocused();
  await expect(other.locator("#save-state")).toHaveText("Saved");
  await expect(noteText(page, "Plan")).toHaveText("base!B1");

  await clash("A2", "B2");
  await bar.getByRole("button", { name: "Use theirs" }).focus();
  await other.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(noteText(other, "Plan")).toBeFocused();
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
  await openNotes(page);
  await addNote(page, "Gone", "still here");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await openNotes(other);
  await expect(noteText(other, "Gone")).toHaveText("still here");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  await expect(page.locator(".notes-row")).toHaveCount(0);

  const bar = other.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await bar.getByRole("button", { name: "Keep it" }).focus();
  await other.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(noteText(other, "Gone")).toBeFocused();
  await expect(other.locator("#save-state")).toHaveText("Saved");
  await expect(rowTitles(page)).toHaveText(["Gone"]);
  expect((await storedNotes(page)).map((n) => n.text)).toEqual(["still here"]);
  await other.close();
});

test("Close on a note deleted in another tab leaves focus on the list", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Other", "text");
  await addNote(page, "Gone", "base");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 800 });
  await openNotes(other);
  await expect(noteText(other, "Gone")).toHaveText("base");

  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  const bar = other.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await bar.getByRole("button", { name: "Close" }).focus();
  await other.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(other.locator("#note-none")).toBeVisible();
  await expect(other.locator(".notes-row", { hasText: "Other" })).toBeFocused();
  await other.close();
});

test("text typed just before a reload is there after it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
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
  await openNotes(page);
  await addNote(page, "Gone", "base");

  const editing = await context.newPage();
  await editing.setViewportSize({ width: 1280, height: 800 });
  await editing.clock.install();
  await openNotes(editing);
  await expect(noteText(editing, "Gone")).toHaveText("base");
  await editing.clock.pauseAt(Date.now() + 60_000);
  const keeping = await context.newPage();
  await keeping.setViewportSize({ width: 1280, height: 800 });
  await openNotes(keeping);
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

test("between the phone and the wide layout the list is a drawer over the note", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Shopping", "milk");
  await addNote(page, "Errands", "post");
  await page.setViewportSize({ width: 700, height: 800 });
  const listPane = page.locator("#list-pane");
  const listButton = page.locator("#list-button");
  await expect(listPane).toBeHidden();
  await expect(listButton).toHaveAttribute("aria-pressed", "false");

  // List opens it, with focus on the open note's row; Escape closes it, focus back on List.
  await listButton.click();
  await expect(listPane).toBeVisible();
  await expect(listButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".notes-row", { hasText: "Errands" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(listPane).toBeHidden();
  await expect(listButton).toBeFocused();

  // A tap on the note beside it closes it too, and opens nothing.
  await listButton.click();
  await page.mouse.click(650, 400);
  await expect(listPane).toBeHidden();
  await expect(listButton).toBeFocused();
  await expect(page.locator("#note-title")).toHaveValue("Errands");

  // Choosing a note opens it and closes the drawer.
  await listButton.click();
  await page.locator(".notes-row", { hasText: "Shopping" }).click();
  await expect(page.locator("#note-title")).toHaveValue("Shopping");
  await expect(listPane).toBeHidden();
  await expect(listButton).toBeFocused();
  // The list hidden here is not remembered: the wide layout still shows it.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(listPane).toBeVisible();
});

test("the open drawer keeps focus off the note, and the header's controls close it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Shopping", "milk");
  await page.setViewportSize({ width: 700, height: 800 });
  const listPane = page.locator("#list-pane");
  const listButton = page.locator("#list-button");
  const outsideList = () =>
    page.evaluate(() => document.activeElement?.closest("#note-pane, #bar") !== null);

  // Tab past the last row skips the note and the bar under the shade.
  await listButton.click();
  await expect(page.locator(".notes-row")).toBeFocused();
  expect(await page.evaluate(() => document.getElementById("note-pane")!.inert)).toBe(true);
  await page.keyboard.press("Tab");
  expect(await outsideList()).toBe(false);
  await page.keyboard.press("Escape");
  await expect(listPane).toBeHidden();
  expect(await page.evaluate(() => document.getElementById("note-pane")!.inert)).toBe(false);

  // The theme switch closes it and still switches.
  const theme = await page.locator("html").getAttribute("data-theme");
  await listButton.click();
  await expect(listPane).toBeVisible();
  await page.locator("#theme-toggle").click();
  await expect(listPane).toBeHidden();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", theme ?? "none");

  // So do Settings and Help, which open as asked.
  await listButton.click();
  await page.locator("#settings-button").click();
  await expect(listPane).toBeHidden();
  await expect(page.locator("#settings-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await listButton.click();
  await page.locator("#help-toggle").click();
  await expect(listPane).toBeHidden();
  await expect(page.locator("#help")).toBeVisible();
  await page.locator("#help-toggle").click();
  await expect(page.locator("#help")).toBeHidden();

  // Shift+Tab out of the search into the header closes it too.
  await listButton.click();
  await page.locator("#search").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(listPane).toBeHidden();
});

test("Split is offered by the note area's width, and shows as Edit without room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Wide", "# Heading");
  await page.locator("#view-split").click();
  const split = page.locator("#view-split");
  const preview = page.locator("#preview");
  await expect(preview).toBeVisible();
  await expect(page.locator("#editor")).toBeVisible();

  // 900px less the 280px list leaves the note 620px: Split shows as Edit.
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(split).toBeHidden();
  await expect(page.locator("#view-edit")).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toBeHidden();
  await expect(page.locator("#editor")).toBeVisible();

  // Hiding the list gives the note the whole 900px: Split again, as chosen.
  await page.locator("#list-button").click();
  await expect(split).toBeVisible();
  await expect(split).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toBeVisible();
  await page.locator("#list-button").click();
  await expect(split).toBeHidden();
  // Still Split once there is room: the choice was kept.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(split).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toBeVisible();
});

test("on a phone: one screen at a time, Back from a note, and the bar on one row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Shopping", "- milk");
  await page.setViewportSize({ width: 320, height: 640 });
  const fit = () =>
    page.evaluate(() => {
      const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
      return {
        header: header.scrollWidth <= header.clientWidth && header.offsetHeight < 60,
        page: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      };
    });

  // The list first: no List or Preview, "⋯" in place of Settings.
  const listButton = page.locator("#list-button");
  const toggle = page.locator("#preview-toggle");
  await expect(page.locator("#list-pane")).toBeVisible();
  await expect(page.locator("#note-pane")).toBeHidden();
  await expect(listButton).toBeHidden();
  await expect(toggle).toBeHidden();
  await expect(page.locator(".notes-views")).toBeHidden();
  await expect(page.locator("#settings-button")).toBeHidden();
  await expect(page.locator("#theme-toggle")).toBeVisible();
  await expect(page.locator("#help-toggle")).toBeVisible();
  expect(await fit()).toEqual({ header: true, page: true });

  // "⋯" holds Settings.
  await page.locator("#more-button").click();
  const more = page.locator("#more-menu");
  await expect(more.getByRole("menuitemradio", { name: "Title" })).toBeVisible();
  await expect(more.getByRole("switch", { name: "Show images from the web" })).toBeVisible();
  await expect(more.locator("#storage-line")).not.toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(more).toBeHidden();

  // Opening a note takes the screen, in Edit, as a history entry Back returns from.
  await page.locator(".notes-row", { hasText: "Shopping" }).click();
  await expect(page.locator("#note-pane")).toBeVisible();
  await expect(page.locator("#list-pane")).toBeHidden();
  await expect(listButton).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#editor")).toBeVisible();
  expect(await fit()).toEqual({ header: true, page: true });
  // The bar's order: ‹, New note (where it is on the list's screen too), List, Preview, ⋯, theme, Help.
  const order = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-tools-header] :is(a, button)")]
      .filter((el) => el.getBoundingClientRect().width > 0 && !el.closest(".ui-menu"))
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((el) => el.id || el.className.split(" ")[0])
  );
  expect(order).toEqual([
    "ui-home",
    "new-button",
    "list-button",
    "preview-toggle",
    "more-button",
    "theme-toggle",
    "help-toggle",
  ]);
  await page.goBack();
  await expect(page.locator("#list-pane")).toBeVisible();
  await expect(page.locator("#note-pane")).toBeHidden();

  // Preview is remembered for the next note opened on the phone; List returns to the list too.
  await page.locator(".notes-row", { hasText: "Shopping" }).click();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#preview")).toBeVisible();
  await expect(page.locator("#editor")).toBeHidden();
  await listButton.click();
  await expect(page.locator("#list-pane")).toBeVisible();
  await expect(page.locator(".notes-row", { hasText: "Shopping" })).toBeFocused();
  await page.locator(".notes-row", { hasText: "Shopping" }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#preview")).toBeVisible();
  await page.reload();
  // After a reload on the note's entry, the note is still the screen.
  await expect(page.locator("#note-pane")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page.locator("#list-pane")).toBeVisible();

  // A new note opens in Edit, whatever the phone's view.
  await page.locator("#new-button").click();
  await expect(page.locator("#note-title")).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#editor")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#list-pane")).toBeVisible();
  expect(await fit()).toEqual({ header: true, page: true });
});

test("on a phone, New note refused by the open note's bar leaves the list as it was", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Gone", "base");
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 320, height: 640 });
  await openNotes(phone);
  await phone.locator(".notes-row", { hasText: "Gone" }).click();
  await expect(noteText(phone, "Gone")).toHaveText("base");

  // Deleted in the other tab while open here, then edited here: the bar waits for a choice.
  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  const bar = phone.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await noteText(phone, "Gone").click();
  await phone.keyboard.press("ControlOrMeta+End");
  await phone.keyboard.type(" mine");
  await phone.locator("#preview-toggle").click();
  await expect(phone.locator("#preview-toggle")).toHaveAttribute("aria-pressed", "true");
  await phone.goBack();
  await expect(phone.locator("#list-pane")).toBeVisible();
  const entries = await phone.evaluate(() => history.length);

  await phone.locator("#new-button").click();
  await expect(bar.getByRole("button", { name: "Keep it" })).toBeFocused();
  await expect(phone.locator("#list-pane")).toBeVisible();
  await expect(phone.locator("#note-pane")).toBeHidden();
  await expect(phone.locator("body")).toHaveAttribute("data-screen", "list");
  await expect(phone.locator("#preview-toggle")).toHaveAttribute("aria-pressed", "true");
  expect(await phone.evaluate(() => history.length)).toBe(entries);

  // Kept, focus back on its row (the note is not on the screen), and New note goes ahead, in Edit.
  await phone.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(phone.locator(".notes-row", { hasText: "Gone" })).toBeFocused();
  await phone.locator("#new-button").click();
  await expect(phone.locator("#note-title")).toBeFocused();
  await expect(phone.locator("#preview-toggle")).toHaveAttribute("aria-pressed", "false");
  await phone.close();
});

test("renaming is saved like the text and kept after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Shopping", "milk");
  await page.locator("#note-title").fill("Groceries");
  await expect(rowTitles(page)).toHaveText(["Groceries"]);
  await expect(page.locator("#save-state")).toHaveText("Saved");
  expect((await storedNotes(page)).map((n) => [n.title, n.text])).toEqual([["Groceries", "milk"]]);
  await page.reload();
  await expect(page.locator("#note-title")).toHaveValue("Groceries");
  await expect(noteText(page, "Groceries")).toHaveText("milk");
});

test("Pin to top keeps a note above the others, after a reload too, until Unpin", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Alpha", "a");
  await addNote(page, "Beta", "b");
  await addNote(page, "Gamma", "c");
  await expect(rowTitles(page)).toHaveText(["Gamma", "Beta", "Alpha"]);
  const pinItem = page.locator("#pin-item");

  await page.locator(".notes-row", { hasText: "Alpha" }).click();
  const before = (await storedNotes(page)).find((n) => n.title === "Alpha")!;
  await page.locator("#note-menu-button").click();
  await expect(pinItem).toHaveText("Pin to top");
  await pinItem.click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Gamma", "Beta"]);
  const alpha = page.locator(".notes-row", { hasText: "Alpha" });
  await expect(alpha.getByRole("img", { name: "Pinned" })).toBeVisible();
  // Saved at once, the changed time as it was.
  await expect
    .poll(async () => (await storedNotes(page)).find((n) => n.title === "Alpha"))
    .toMatchObject({ pinned: true, updated: before.updated, rev: before.rev + 1 });

  await page.reload();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Gamma", "Beta"]);
  await page.locator("#note-menu-button").click();
  await expect(pinItem).toHaveText("Unpin");
  await pinItem.click();
  await expect(rowTitles(page)).toHaveText(["Gamma", "Beta", "Alpha"]);
  await expect(page.getByRole("img", { name: "Pinned" })).toHaveCount(0);
});

test("search ignores case and accents, and marks the rows and the opened note", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Plans", "Meet at the Café on Tuesday");
  await addNote(page, "Errands", "post");
  await page.locator("#search").fill("CAFE tues");
  await expect(rowTitles(page)).toHaveText(["Plans"]);
  await expect(page.locator(".notes-row mark")).toHaveText(["Café", "Tues"]);

  await page.locator(".notes-row", { hasText: "Plans" }).click();
  await expect(page.locator("#note-title")).toHaveValue("Plans");
  const marks = page.locator("#editor .cm-find");
  await expect(marks).toHaveText(["Café", "Tues"]);
  await expect(page.locator("#editor .cm-find-current")).toHaveText("Café");
  // Escape in the editor clears them.
  await noteText(page, "Plans").focus();
  await page.keyboard.press("Escape");
  await expect(marks).toHaveCount(0);

  // A word in no note: no rows, and the list says so.
  await page.locator("#search").fill("zebra");
  await expect(page.locator(".notes-row")).toHaveCount(0);
  await expect(page.locator("#list-empty")).toContainText("No note matches the search.");
  await page.locator("#search").fill("");
  await expect(rowTitles(page)).toHaveText(["Errands", "Plans"]);
});

test("find and replace in a note: Mod-F, Replace, All as one undo, and Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await importNote(page, "Pets", "cat dog cat bird cat");
  const findbar = page.locator("#findbar");
  const count = page.locator("#find-count");

  // From the preview, the menu item switches to Edit and opens the bar.
  await page.locator("#view-preview").click();
  await page.locator("#note-menu-button").click();
  await page.locator("#find-item").click();
  await expect(findbar).toBeVisible();
  await expect(page.locator("#view-edit")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#find-input")).toBeFocused();
  await page.locator("#find-input").fill("cat");
  await expect(count).toHaveText("1 of 3");
  await expect(page.locator("#replace-row")).toBeVisible();

  const text = noteText(page, "Pets");
  await page.locator("#replace-input").fill("fox");
  // Typing chose the first match, so Replace replaces it and moves on.
  await page.locator("#replace-one").click();
  await expect(text).toHaveText("fox dog cat bird cat");
  await expect(count).toHaveText("1 of 2");
  // With the caret moved off the match, the first press only chooses one.
  await text.press("ControlOrMeta+End");
  await page.locator("#replace-one").click();
  await expect(text).toHaveText("fox dog cat bird cat");
  await page.locator("#replace-all").click();
  await expect(text).toHaveText("fox dog fox bird fox");
  await expect(count).toHaveText("Replaced 2");
  await expect(page.locator("#save-state")).toHaveText("Saved");

  // Replace all is one step of undo.
  await text.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).toHaveText("fox dog cat bird cat");

  // Escape closes the bar; Mod-F in the editor opens it again.
  await page.keyboard.press("Escape");
  await expect(findbar).toBeHidden();
  await expect(page.locator("#editor .cm-find")).toHaveCount(0);
  await text.focus();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(findbar).toBeVisible();
  await expect(page.locator("#editor .cm-find")).toHaveCount(2);
});

test("Edit, Split and Preview, and Mod-E between Edit and Preview", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await importNote(page, "Views", "# Heading\n\nSome *text*.");
  const editor = page.locator("#editor");
  const preview = page.locator("#preview");
  const view = (name: string) => page.locator(`#view-${name}`);

  await view("split").click();
  await expect(editor).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("heading", { level: 1, name: "Heading" })).toBeVisible();

  await view("preview").click();
  await expect(view("preview")).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toBeHidden();
  await expect(page.getByRole("region", { name: "Preview" }).locator("em")).toHaveText("text");

  await view("edit").click();
  await expect(preview).toBeHidden();
  await expect(editor).toBeVisible();

  await noteText(page, "Views").focus();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(view("preview")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Preview" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+e");
  await expect(view("edit")).toHaveAttribute("aria-pressed", "true");
  await expect(noteText(page, "Views")).toBeFocused();
});

test("in Split the preview follows the editor's scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  const text = Array.from(
    { length: 80 },
    (_, i) => `## Section ${i + 1}\n\nThe text of section ${i + 1}.\n`
  ).join("\n");
  await importNote(page, "Long", text);
  await page.locator("#view-split").click();
  await expect(page.locator("#preview h2").first()).toHaveText("Section 1");

  /** The section at the top of the editor and at the top of the preview. */
  const tops = () =>
    page.evaluate(() => {
      const number = (el: Element | null | undefined) =>
        Number(/(\d+)/.exec(el?.textContent ?? "")?.[1] ?? NaN);
      const scroller = document.querySelector("#editor .cm-scroller")!;
      const content = document.querySelector("#editor .cm-content")!.getBoundingClientRect();
      const top = scroller.getBoundingClientRect().top;
      let line: Element | null | undefined = document
        .elementFromPoint(content.left + 20, top + 2)
        ?.closest(".cm-line");
      // A blank line belongs to the section above it.
      while (line && !/\d/.test(line.textContent ?? "")) line = line.previousElementSibling;
      const preview = document.querySelector("#preview .notes-preview")!;
      const at = preview.getBoundingClientRect().top;
      const block = [...preview.children].find((el) => el.getBoundingClientRect().bottom > at + 1);
      return { editor: number(line), preview: number(block), scrolled: preview.scrollTop };
    });

  /**
   * Scrolls the editor to `fraction` of its height, as the scrollbar does, then by less than a
   * line so the middle of a line is at the top: neither side can then round to the line above.
   */
  const scrollTo = (fraction: number) =>
    page.evaluate(async (fraction) => {
      const scroller = document.querySelector("#editor .cm-scroller")!;
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      scroller.scrollTop = scroller.scrollHeight * fraction;
      await frame();
      await frame();
      const top = scroller.getBoundingClientRect().top;
      const left = document.querySelector("#editor .cm-content")!.getBoundingClientRect().left;
      const line = document.elementFromPoint(left + 20, top + 2)!.closest(".cm-line")!;
      const box = line.getBoundingClientRect();
      scroller.scrollTop += box.top + box.height / 2 - top;
    }, fraction);
  /** Both show the same section, the preview scrolled. */
  const together = () =>
    expect
      .poll(async () => {
        const t = await tops();
        return t.scrolled > 0 && t.editor === t.preview ? t.editor : null;
      })
      .not.toBeNull();

  await scrollTo(0.5);
  await together();
  const half = (await tops()).editor;
  expect(half).toBeGreaterThan(20);
  await scrollTo(0.25);
  await together();
  expect((await tops()).editor).toBeLessThan(half);

  await page.evaluate(() => {
    document.querySelector("#editor .cm-scroller")!.scrollTop = 0;
  });
  await expect.poll(async () => (await tops()).scrolled).toBe(0);
});

test("the preview shows scripts, event attributes and unsafe links as text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await openNotes(page);
  await importNote(
    page,
    "Unsafe",
    [
      "<script>alert(1)</script>",
      "",
      'Inline <img src=x onerror="alert(2)"> tag.',
      "",
      "[click](javascript:alert(3))",
      "",
      "<javascript:x>",
      "",
      "[fine](https://example.com/)",
    ].join("\n")
  );
  await page.locator("#view-preview").click();
  const preview = page.locator("#preview");
  await expect(preview).toContainText("<script>alert(1)</script>");
  await expect(preview).toContainText('<img src=x onerror="alert(2)">');
  await expect(preview).toContainText("click");
  await expect(preview).toContainText("javascript:x");
  await expect(preview.locator("script, img, iframe, [onerror]")).toHaveCount(0);
  await expect(preview.locator('a[href^="javascript"], a[href^="JAVASCRIPT"]')).toHaveCount(0);
  await expect(preview.locator(".md-link-blocked", { hasText: "click" })).toHaveAttribute(
    "title",
    "javascript:alert(3)"
  );
  const fine = preview.getByRole("link", { name: "fine" });
  await expect(fine).toHaveAttribute("href", "https://example.com/");
  await expect(fine).toHaveAttribute("rel", "noopener noreferrer");
  expect(dialogs).toEqual([]);
});

test("ticking a task in the preview writes [x] into the text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await importNote(page, "Tasks", "- [ ] milk\n- [ ] eggs");
  await page.locator("#view-split").click();
  const milk = page.getByRole("checkbox", { name: "milk" });
  await milk.check();
  await expect(noteText(page, "Tasks")).toHaveText("- [x] milk- [ ] eggs");
  await expect(milk).toBeChecked();
  await expect(page.locator("#save-state")).toHaveText("Saved");
  expect((await storedNotes(page))[0].text).toBe("- [x] milk\n- [ ] eggs");
  await milk.uncheck();
  await expect(noteText(page, "Tasks")).toHaveText("- [ ] milk- [ ] eggs");
});

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test.describe(() => {
  // Requests the site's service worker makes would get past page.route in WebKit.
  test.use({ serviceWorkers: "block" });
  test("images from the web wait for Show images; images in the note always show", async ({
    page,
  }) => {
    // Nothing leaves the test: the remote image is answered here.
    await page.route("https://images.example.com/**", (route) =>
      route.fulfill({ contentType: "image/png", body: Buffer.from(PNG, "base64") })
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await openNotes(page);
    await importNote(
      page,
      "Pictures",
      `![dot](data:image/png;base64,${PNG})\n\n![cat](https://images.example.com/cat.png)`
    );
    await page.locator("#view-preview").click();
    const preview = page.locator("#preview");
    await expect(preview.getByRole("img", { name: "dot" })).toHaveAttribute(
      "src",
      `data:image/png;base64,${PNG}`
    );
    const off = preview.locator(".md-image-off");
    await expect(off).toContainText("cat");
    await expect(off).toContainText("images.example.com");
    await expect(preview.locator('img[src^="https:"]')).toHaveCount(0);

    await page.locator("#settings-button").click();
    const images = page.getByRole("switch", { name: "Show images from the web" });
    await images.click();
    await expect(images).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    const cat = preview.getByRole("img", { name: "cat" });
    await expect(cat).toHaveAttribute("src", "https://images.example.com/cat.png");
    await expect(cat).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(off).toHaveCount(0);
    // Kept in the prefs for the next visit.
    await page.reload();
    await expect(page.locator("#preview").getByRole("img", { name: "cat" })).toBeVisible();
  });
});

test("Mod-Alt-N opens a new note from anywhere, the title focused", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "First", "text");
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page.locator("#note-title")).toBeFocused();
  await expect(page.locator("#note-title")).toHaveValue("");
  await expect(page.locator("#view-edit")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("Second");
  await expect(rowTitles(page)).toHaveText(["Second", "First"]);
  // From the search too.
  await page.locator("#search").focus();
  await page.keyboard.press("ControlOrMeta+Alt+n");
  await expect(page.locator("#note-title")).toBeFocused();
  // A new note left empty is dropped when another opens.
  await page.locator(".notes-row", { hasText: "First" }).click();
  await expect(rowTitles(page)).toHaveText(["Second", "First"]);
});

test("Copy Markdown and Copy formatted put the note on the clipboard", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium lets a test grant clipboard access.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await importNote(page, "Copy", "# Title\n\n**bold** text");

  await page.locator("#note-menu-button").click();
  await page.locator("#copy-item").click();
  await expect(page.locator("#status-note")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "# Title\n\n**bold** text"
  );

  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.locator("#note-menu-button").click();
  await page.locator("#copy-formatted-item").click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        if (!item?.types.includes("text/html")) return null;
        return {
          html: await (await item.getType("text/html")).text(),
          text: await (await item.getType("text/plain")).text(),
        };
      })
    )
    .toEqual({
      html: expect.stringContaining("<strong>bold</strong>"),
      text: "# Title\n\n**bold** text",
    });
});

test("Notes has no automated WCAG A/AA violations in either theme", async ({ page }) => {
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
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await expect(page.locator("#list-empty")).toBeVisible();
  await scan("the empty list");

  await addNote(page, "Shopping", "milk");
  await importNote(
    page,
    "Everything",
    [
      "---",
      "tags: demo",
      "---",
      "# Heading",
      "",
      "Some *em*, **strong**, ~~struck~~, `code` and a [link](https://example.com/).",
      "",
      "- [ ] a task",
      "- [x] done",
      "",
      "> A quote",
      "",
      "| A | B |",
      "|:--|--:|",
      "| 1 | 2 |",
      "",
      "```js",
      "const a = 1;",
      "```",
      "",
      "<b>raw</b> and [blocked](javascript:x) and ![remote](https://images.example.com/a.png)",
    ].join("\n")
  );
  await page.locator("#search").fill("milk");
  await expect(page.locator(".notes-row mark")).toHaveText(["milk"]);
  await scan("the list with a search");
  await page.locator("#search").fill("");
  await expect(page.locator(".notes-row")).toHaveCount(2);

  await page.locator("#view-edit").click();
  await scan("a note in Edit");
  await page.locator("#view-split").click();
  await expect(page.locator("#preview")).toBeVisible();
  await scan("a note in Split");
  await page.locator("#view-preview").click();
  await expect(page.locator("#editor")).toBeHidden();
  await scan("a note in Preview");

  await page.locator("#settings-button").click();
  await expect(page.locator("#settings-menu")).toBeVisible();
  await expect(page.locator("#storage-line")).not.toBeEmpty();
  await scan("the Settings menu");
  await page.keyboard.press("Escape");
  await page.locator("#help-toggle").click();
  await expect(page.locator("#help")).toBeVisible();
  await scan("the Help dock");
  await page.locator("#help-toggle").click();
  await expect(page.locator("#help")).toBeHidden();

  await page.setViewportSize({ width: 700, height: 800 });
  await page.locator("#list-button").click();
  await expect(page.locator("#list-pane")).toBeVisible();
  await scan("the list drawer");
  await page.keyboard.press("Escape");
  await expect(page.locator("#list-pane")).toBeHidden();

  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator("#note-pane")).toBeHidden();
  await scan("the phone's list");
  await page.locator(".notes-row", { hasText: "Everything" }).click();
  await expect(page.locator("#note-pane")).toBeVisible();
  await scan("the phone's note");
  await page.locator("#preview-toggle").click();
  await expect(page.locator("#preview")).toBeVisible();
  await scan("the phone's note in Preview");
  await page.locator("#more-button").click();
  await expect(page.locator("#more-menu")).toBeVisible();
  await scan("the phone's ⋯ menu");
});

test("a note chosen in the drawer but refused by the open note's bar closes the drawer", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Other", "text");
  await addNote(page, "Gone", "base");
  const narrow = await context.newPage();
  await narrow.setViewportSize({ width: 700, height: 800 });
  await openNotes(narrow);
  await expect(noteText(narrow, "Gone")).toHaveText("base");

  // Deleted in the other tab, then edited here: the bar waits for a choice.
  await page.locator("#note-menu-button").click();
  await page.locator("#delete-item").click();
  const bar = narrow.locator("#bar");
  await expect(bar).toContainText("Deleted in another tab");
  await noteText(narrow, "Gone").click();
  await narrow.keyboard.press("ControlOrMeta+End");
  await narrow.keyboard.type(" mine");

  await narrow.locator("#list-button").click();
  await expect(narrow.locator("#list-pane")).toBeVisible();
  await narrow.locator(".notes-row", { hasText: "Other" }).click();
  await expect(narrow.locator("#list-pane")).toBeHidden();
  await expect(bar.getByRole("button", { name: "Keep it" })).toBeFocused();
  await expect(narrow.locator("#note-title")).toHaveValue("Gone");
  await narrow.close();
});

test("files dropped anywhere on the page are imported, the editor and preview included", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
  await addNote(page, "Open", "kept");
  const drop = (selector: string, name: string, text: string) =>
    page.locator(selector).evaluate(
      (target, [name, text]) => {
        const data = new DataTransfer();
        data.items.add(new File([text], name, { type: "text/markdown" }));
        target.dispatchEvent(
          new DragEvent("dragenter", { dataTransfer: data, bubbles: true, cancelable: true })
        );
        const shown = document.body.classList.contains("dragging");
        const event = new DragEvent("drop", {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(event);
        // Taken by the page: the browser does not open the file in place of Notes.
        return { shown, taken: event.defaultPrevented };
      },
      [name, text]
    );
  expect(await drop("#editor .cm-content", "Editor.md", "from the editor")).toEqual({
    shown: true,
    taken: true,
  });
  await expect(page.locator("#bar")).toHaveText("Added 1 note.");
  await expect(page.locator("body")).not.toHaveClass(/dragging/);
  expect(await drop("#preview", "Preview.md", "from the preview")).toEqual({
    shown: true,
    taken: true,
  });
  await expect(rowTitles(page)).toHaveCount(3);
  // The note open when the first file came in kept its text.
  expect((await storedNotes(page)).find((n) => n.title === "Open")?.text).toBe("kept");
});
