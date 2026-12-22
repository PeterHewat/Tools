/** What is drawn or typed survives a failed save, a second tab, a reload and a bad file. */
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openNotes } from "./notes-page.js";

const shapes = (page: Page) => page.locator("#layer-document [data-element-id]:not(.hit-area)");
const saved = (page: Page) => expect(page.locator("#doc-dirty")).toHaveClass(/hidden/);
const openNames = (page: Page) =>
  page
    .locator("#doc-list .doc-title-input:not(.doc-name-marks)")
    .evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));

/** A drag of the rectangle tool, its corners as fractions of the canvas. */
async function drawRect(page: Page, from: number, to: number) {
  // Pressed again, the tool in use goes back to Select.
  const tool = page.locator('[data-tool="rect"]');
  if ((await tool.getAttribute("aria-pressed")) !== "true") await tool.click();
  const canvas = await page.locator("#viewport-svg").boundingBox();
  if (!canvas) throw new Error("Drawing surface is missing");
  await page.mouse.move(canvas.x + canvas.width * from, canvas.y + canvas.height * from);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * to, canvas.y + canvas.height * to, { steps: 6 });
  await page.mouse.up();
}

async function newDrawing(page: Page) {
  await page.goto("/Tools/svg/");
  await page.locator("#menu-document-btn").click();
  await page.locator("#btn-new-doc").click();
  await page.locator("#menu-document-btn").click();
  await expect(shapes(page)).toHaveCount(0);
}

/** Every write to IndexedDB fails from here on, until `allow`. */
const refuseWrites = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { real?: typeof IDBObjectStore.prototype.put };
    w.real = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
const allowWrites = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { real: typeof IDBObjectStore.prototype.put };
    IDBObjectStore.prototype.put = w.real;
  });

test("an SVG leaving coordinates out imports, saves and opens again", async ({ page }) => {
  const alerts: string[] = [];
  page.on("dialog", (dialog) => {
    if (dialog.type() === "alert") alerts.push(dialog.message());
    void dialog.accept();
  });
  await newDrawing(page);
  await page.locator("#menu-document-btn").click();
  await page
    .getByRole("textbox", { name: "SVG source (editable)" })
    .fill(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle r="5"/><line x2="9" y2="9" stroke="#000000"/><rect x="1" y="1" width="-4" height="3"/></svg>'
    );
  // The rect has no usable size, which no browser draws either.
  await expect(shapes(page)).toHaveCount(2);
  await saved(page);
  await page.reload();
  await expect(shapes(page)).toHaveCount(2);
  expect(alerts).toEqual([]);
});

test("a new drawing started while the examples still load is the one that stays open", async ({
  page,
}) => {
  // Reading a stored drawing takes a while, as it can on a slow machine.
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      if (this.name === "data" && this.transaction.mode === "readonly")
        Object.defineProperty(request, "onsuccess", {
          set(done: (event: Event) => void) {
            request.addEventListener("success", (event) => {
              document.documentElement.dataset.reading = "";
              setTimeout(() => {
                done.call(request, event);
                document.documentElement.dataset.read = "";
              }, 1500);
            });
          },
        });
      return request;
    };
  });
  await page.goto("/Tools/svg/");
  await expect(page.locator("html[data-reading]")).toBeAttached();
  await page.locator("#menu-document-btn").click();
  await page.locator("#btn-new-doc").click();
  await expect.poll(() => openNames(page)).toContain("Untitled");
  await expect(page.locator("html[data-read]")).toBeAttached();
  await saved(page);
  await drawRect(page, 0.4, 0.5);
  await expect(shapes(page)).toHaveCount(1);
});

test("a drawing changed in two tabs keeps both versions", async ({ page, context }) => {
  await newDrawing(page);
  await drawRect(page, 0.4, 0.5);
  await saved(page);
  const other = await context.newPage();
  await other.goto("/Tools/svg/");
  await expect(shapes(other)).toHaveCount(1);

  // Nothing unsaved here: what the other tab saved is taken up.
  await drawRect(other, 0.55, 0.6);
  await saved(other);
  await expect(shapes(page)).toHaveCount(2);

  // Both changed at once: the one saved second becomes a copy.
  await page.evaluate(() => {
    // As a tab that has not heard of the save yet.
    BroadcastChannel.prototype.postMessage = () => {};
  });
  await drawRect(page, 0.62, 0.7);
  await other.evaluate(() => {
    BroadcastChannel.prototype.postMessage = () => {};
  });
  await drawRect(other, 0.3, 0.35);
  await saved(page);
  await saved(other);
  const told = page.getByText("was changed in another tab").first();
  const toldOther = other.getByText("was changed in another tab").first();
  await expect
    .poll(async () => Number(await told.isVisible()) + Number(await toldOther.isVisible()))
    .toBe(1);
  await expect(shapes(page)).toHaveCount(3);
  await expect(shapes(other)).toHaveCount(3);
  await page.reload();
  await page.locator("#menu-document-btn").click();
  await expect
    .poll(async () => (await openNames(page)).filter((n) => n.startsWith("Untitled")))
    .toEqual(["Untitled copy", "Untitled"]);
});

test("a drawing that cannot be saved is not left without asking", async ({ page }) => {
  await newDrawing(page);
  await saved(page);
  await refuseWrites(page);
  await drawRect(page, 0.4, 0.5);
  const failure = page.getByRole("dialog", { name: "Storage failed" });
  await expect(failure).toBeVisible();
  await failure.getByRole("button", { name: "OK" }).click();
  await page.locator("#menu-document-btn").click();
  await page.locator("#btn-new-doc").click();
  const ask = page.getByRole("dialog").filter({ hasText: "could not be saved" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(shapes(page)).toHaveCount(1);
  await allowWrites(page);
  await page.locator("#btn-new-doc").click();
  await expect(shapes(page)).toHaveCount(0);
  await page.reload();
  await page.locator("#menu-document-btn").click();
  await expect.poll(async () => (await openNames(page)).length).toBeGreaterThan(1);
});

test.describe("without the site worker", () => {
  // Once it has the page, the worker answers for the demos itself, and they are not held back.
  test.use({ serviceWorkers: "block" });
  test("a drawing made while the first visit fetches its demos becomes a document", async ({
    page,
  }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/svg/demos/**", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/Tools/svg/");
    await drawRect(page, 0.4, 0.5);
    await expect(shapes(page)).toHaveCount(1);
    release();
    await saved(page);
    await page.waitForFunction(() => localStorage.getItem("svg.demos") !== null);
    await expect(shapes(page)).toHaveCount(1);
    await page.reload();
    await expect(shapes(page)).toHaveCount(1);
  });
});

test("a last document that cannot be opened gives way to another", async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await newDrawing(page);
  await saved(page);
  // Damage beyond repair, in the document that is open.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("svg");
        open.onerror = () => reject(open.error as Error);
        open.onsuccess = () => {
          const tx = open.result.transaction(["meta", "data"], "readwrite");
          const list = tx.objectStore("meta").getAll();
          list.onsuccess = () => {
            const all = list.result as { id: string; name: string }[];
            const { id } = all.find((d) => d.name === "Untitled")!;
            tx.objectStore("data").put({ id, data: { version: 1, artboard: null } });
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      })
  );
  await page.reload();
  // The next in the list, and it saves.
  await expect(shapes(page).first()).toBeAttached();
});

test("a task's title typed just before a reload is kept", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await page.locator("#add-input").fill("Paint");
  await page.locator("#add-input").press("Enter");
  await page.locator(".tasks-title", { hasText: "Paint" }).click();
  await page.locator(".tasks-editor-title").fill("Paint the hall");
  await page.locator(".tasks-editor-note").fill("Two coats");
  await page.reload();
  await expect(page.locator(".tasks-row .tasks-text")).toHaveText("Paint the hall");
  await page.locator(".tasks-title", { hasText: "Paint the hall" }).click();
  await expect(page.locator(".tasks-editor-note")).toHaveValue("Two coats");

  // And without a reload, once typing pauses.
  await page.locator(".tasks-editor-title").fill("Paint both halls");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            const open = indexedDB.open("tools-tasks");
            open.onsuccess = () => {
              const db = open.result;
              const all = db
                .transaction(db.objectStoreNames[0])
                .objectStore(db.objectStoreNames[0]);
              const read = all.getAll();
              read.onsuccess = () => {
                db.close();
                resolve(JSON.stringify(read.result));
              };
            };
          })
      )
    )
    .toContain("Paint both halls");
});

test("a task's text that cannot be saved stays until it can", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await page.locator("#add-input").fill("Paint");
  await page.locator("#add-input").press("Enter");
  await page.locator(".tasks-title", { hasText: "Paint" }).click();
  await refuseWrites(page);
  await page.locator(".tasks-editor-title").fill("Paint the hall");
  await page.locator("[data-editing] .tasks-open").click();
  await expect(page.locator("#alert")).toContainText("could not be saved");
  await expect(page.locator(".tasks-editor-title")).toHaveValue("Paint the hall");
  await allowWrites(page);
  await page.locator("[data-editing] .tasks-open").click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(page.locator(".tasks-row .tasks-text")).toHaveText("Paint the hall");
  await expect(page.locator("#alert")).toBeHidden();
});

test("leaving Notes with an edit the store refused asks first", async ({ page }) => {
  await openNotes(page);
  await page.locator("#new-button").click();
  await page.locator("#note-title").pressSequentially("Shopping");
  await expect(page.locator("#save-state")).toHaveText("Saved");
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await refuseWrites(page);
  await page.locator("#note-title").pressSequentially(" list");
  await expect(page.locator("#save-error")).toContainText("Not saved");
  await page.reload();
  expect(asked).toEqual(["beforeunload"]);
  await expect(page.locator("#note-title")).toHaveValue("Shopping list");
});
