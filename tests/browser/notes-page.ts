import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** Waits until Notes has read its store and started: a press before that is not acted on, or waits. */
export const notesStarted = (page: Page) =>
  expect(page.locator("#note-title")).toHaveClass(/ui-one-line/);

export async function openNotes(page: Page): Promise<void> {
  await page.goto("/Tools/notes/");
  await notesStarted(page);
}
