import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/** What a browser logs as an error though nothing on the page went wrong. */
const HARMLESS = [
  // WebKit reports the SVG app's viewport key for Android keyboards, which Safari ignores.
  /^Viewport argument key "interactive-widget"/,
  // Firefox reports each picture the service worker was still handing over when the page was left,
  // as a test leaving the index at once does. site.spec.ts checks that the pictures do load.
  /Failed to load ‘[^’]+\.svg’\. A ServiceWorker intercepted the request and encountered an unexpected error/,
];

const errorLists = new WeakMap<Page, string[]>();

/** Fails each test of the calling file whose page throws or logs an error. */
export function failOnPageErrors(): void {
  test.beforeEach(({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      const text = message.text();
      if (message.type() === "error" && !HARMLESS.some((known) => known.test(text)))
        errors.push(text);
    });
    errorLists.set(page, errors);
  });
  test.afterEach(({ page }) => {
    expect(errorLists.get(page)).toEqual([]);
  });
}

/** Forgets the errors so far that a test caused on purpose: those holding `text`, or all. */
export function forgetPageErrors(page: Page, text = ""): void {
  const errors = errorLists.get(page) ?? [];
  // In place: the page goes on adding to this list.
  errors.splice(0, errors.length, ...errors.filter((error) => !error.includes(text)));
}
