import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const errorLists = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  errorLists.set(page, errors);
  // The settle waits three seconds after a tick: the tests move the clock on instead.
  await page.clock.install();
});
test.afterEach(async ({ page }) => {
  expect(errorLists.get(page)).toEqual([]);
});

/** The rows of one list ("To do", "Blocked", "Done"), by their task's title. */
const list = (page: Page, label: string) => page.locator(`.tasks-list[aria-label="${label}"]`);
const titles = (within: Locator) => within.locator(".tasks-row .tasks-text");
const row = (page: Page, title: string) =>
  page
    .locator(".tasks-row")
    .filter({ has: page.locator(".tasks-text", { hasText: new RegExp(`^${title}$`) }) });
const tick = (page: Page, title: string) => row(page, title).locator(".tasks-tick");
const count = (page: Page, section: string) =>
  page.locator(".tasks-section-head", { hasText: section }).locator(".tasks-count");

async function addTasks(page: Page, ...names: string[]) {
  const field = page.locator("#add-input");
  for (const name of names) {
    await field.fill(name);
    await field.press("Enter");
    await expect(row(page, name)).toHaveCount(1);
  }
}

async function openEditor(page: Page, title: string) {
  await row(page, title).locator(".tasks-title").click();
  await expect(page.locator(".tasks-editor")).toBeVisible();
}

async function menu(page: Page, item: string) {
  await page.locator("#project-button").click();
  await page.locator("#project-menu .ui-menu-item", { hasText: item }).click();
}

test("Tasks builds a chain by typing, and a tick unlocks the next step once the view settles", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  // The first visit opens an empty project called "Tasks".
  await expect(page.locator("#project-name")).toHaveText("Tasks");
  await expect(page.locator(".tasks-empty")).toHaveText("No tasks yet. Add one below.");

  await addTasks(page, "Buy paint");
  // Add a chain of steps tags the field: each task typed comes after the one before.
  await openEditor(page, "Buy paint");
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(page.locator("#tag-text")).toHaveText("chain after Buy paint");
  await expect(page.locator("#add-input")).toBeFocused();
  await addTasks(page, "Paint walls", "Hang pictures");
  await expect(page.locator("#tag-text")).toHaveText("chain after Hang pictures");
  // Each step goes straight to Blocked, which unfolds to show it.
  await expect(titles(list(page, "To do"))).toHaveText(["Buy paint"]);
  await expect(titles(list(page, "Blocked"))).toHaveText(["Paint walls", "Hang pictures"]);
  await expect(row(page, "Hang pictures")).toBeInViewport();
  // The row just added is lit for a moment.
  await expect(row(page, "Hang pictures")).toHaveAttribute("data-added", "");
  await expect(row(page, "Hang pictures").locator(".tasks-needs")).toHaveText("needs Paint walls");
  // A To do row names the next step instead, never the whole chain.
  await expect(row(page, "Buy paint").locator(".tasks-unlocks")).toHaveText("unlocks Paint walls");
  // "needs …" takes a second line inside the row, so that row is no taller than one without.
  expect(await row(page, "Hang pictures").evaluate((el) => el.getBoundingClientRect().height)).toBe(
    await row(page, "Buy paint").evaluate((el) => el.getBoundingClientRect().height)
  );
  // Backspace in the empty field removes the tag.
  await page.locator("#add-input").press("Backspace");
  await expect(page.locator("#tag")).toBeHidden();
  await page.locator("#add-input").blur();
  await expect(titles(list(page, "To do"))).toHaveText(["Buy paint"]);
  // To do folds like Blocked and Done, and starts open.
  await page.locator(".tasks-fold", { hasText: "To do" }).click();
  await expect(list(page, "To do")).toBeHidden();
  await page.locator(".tasks-fold", { hasText: "To do" }).click();
  await expect(titles(list(page, "To do"))).toHaveText(["Buy paint"]);
  await expect(count(page, "Blocked")).toHaveText("2");

  // A tick says what it unlocked, and the row stays where it is until the view settles.
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await expect(tick(page, "Buy paint")).toHaveAttribute("aria-checked", "true");
  await expect(titles(list(page, "To do"))).toHaveText(["Buy paint"]);
  // Ticking it again undoes the tick.
  await tick(page, "Buy paint").click();
  await expect(tick(page, "Buy paint")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#status")).toHaveText("Waiting again for Buy paint: Paint walls");
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await page.clock.runFor(2000);
  await expect(titles(list(page, "To do"))).toHaveText(["Buy paint"]);
  await page.clock.runFor(1500);
  await expect(titles(list(page, "To do"))).toHaveText(["Paint walls"]);
  await expect(page.locator("#status")).toHaveText("");
  await expect(count(page, "Done")).toHaveText("1");
  await expect(count(page, "Blocked")).toHaveText("1");
});

test("a task ticked, then opened at once, opens where it is shown and settles when closed", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Sand", "Prime");
  await page.locator("#add-input").blur();
  await tick(page, "Prime").click();
  await row(page, "Prime").locator(".tasks-title").click();
  // The view settles, but the row stays in Ready, not in the folded Done.
  const editor = list(page, "To do").locator(".tasks-editor");
  await expect(editor).toBeVisible();
  await expect(page.locator(".tasks-editor-title")).toBeFocused();
  await expect(page.locator(".tasks-editor-title")).toHaveValue("Prime");
  await page.locator(".tasks-editor-title").press("Escape");
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(titles(list(page, "To do"))).toHaveText(["Sand"]);
  await expect(count(page, "Done")).toHaveText("1");
});

test("Needs and Unlocks hold links as chips, mark what matches, refuse a loop and add a step", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Sand walls");
  await openEditor(page, "Sand walls");
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await addTasks(page, "Paint walls");
  // Without the tag, what is typed next is ready.
  await page.locator("#add-input").press("Backspace");
  await addTasks(page, "Buy sandpaper");
  await page.locator("#add-input").blur();

  // Focusing the field lists the other tasks. One that comes after this one cannot be picked.
  await openEditor(page, "Sand walls");
  const field = page.getByRole("combobox", { name: "Needs" });
  await field.focus();
  const option = page.getByRole("option", { name: /Paint walls/ });
  await expect(option).toHaveAttribute("aria-disabled", "true");
  await expect(option).toContainText("needs this");
  // Typing narrows the list and marks what matches; Enter picks.
  await field.fill("sand");
  await expect(page.getByRole("option")).toHaveText(["Buy sandpaper", "Add “sand”"]);
  await expect(page.locator(".tasks-search-option mark")).toHaveText(["sand"]);
  await field.press("Enter");
  const chips = page.getByRole("list", { name: "Needs" });
  await expect(chips.locator(".tasks-tag-chip")).toHaveText(["Buy sandpaper"]);
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  // A forgotten step goes directly above, and this task comes after it too.
  await field.fill("Mask the floor");
  await page.getByRole("option", { name: "Add “Mask the floor”" }).click();
  await expect(chips.locator(".tasks-tag-chip")).toHaveText(["Buy sandpaper", "Mask the floor"]);
  // Backspace in the empty field removes the last link; × removes any.
  await field.press("Backspace");
  await expect(chips.locator(".tasks-tag-chip")).toHaveText(["Buy sandpaper"]);
  await page.getByRole("button", { name: "Remove: needs Buy sandpaper" }).click();
  await expect(chips).toBeHidden();

  // Unlocks lists what needs this task, and adds a step below the last one it unlocks.
  const next = page.getByRole("list", { name: "Unlocks" });
  await expect(next.locator(".tasks-tag-chip")).toHaveText(["Paint walls"]);
  const beforeField = page.getByRole("combobox", { name: "Unlocks" });
  await beforeField.fill("Fill cracks");
  await page.getByRole("option", { name: "Add “Fill cracks”" }).click();
  await expect(next.locator(".tasks-tag-chip")).toHaveText(["Paint walls", "Fill cracks"]);
  await page.getByRole("button", { name: "Remove: unlocks Fill cracks" }).click();
  await expect(next.locator(".tasks-tag-chip")).toHaveText(["Paint walls"]);
  await page.getByRole("button", { name: "Close editor" }).click();
  // Linking it moved Buy sandpaper above Sand walls, and it stays there. Fill cracks, unlinked,
  // is ready, below Sand walls (Paint walls, between them, is blocked).
  await expect(titles(list(page, "To do"))).toHaveText([
    "Buy sandpaper",
    "Mask the floor",
    "Sand walls",
    "Fill cracks",
  ]);
});

test('"unlocks …" names only what ticking the task would make ready, and holds until the view settles', async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Buy paint", "Buy brushes", "Paint walls", "Buy tape");
  // Paint walls needs both purchases: neither alone unlocks it.
  await openEditor(page, "Paint walls");
  const field = page.getByRole("combobox", { name: "Needs" });
  for (const name of ["Buy paint", "Buy brushes"]) {
    await field.fill(name);
    await field.press("Enter");
  }
  // Escape closes the list of tasks if it is open, then the editor.
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.locator(".tasks-editor")).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await expect(row(page, "Paint walls").locator(".tasks-needs")).toHaveText(
    "needs Buy paint, Buy brushes"
  );
  await expect(row(page, "Buy paint").locator(".tasks-links")).toHaveCount(0);
  await expect(row(page, "Buy brushes").locator(".tasks-links")).toHaveCount(0);

  // Like "needs …", the line holds until the view settles, so no title moves under the finger.
  const top = (title: string) =>
    row(page, title)
      .locator(".tasks-text")
      .evaluate((el) => el.getBoundingClientRect().top);
  const brushes = await top("Buy brushes");
  await tick(page, "Buy paint").click();
  // Drawn ticked: the redraw is done, so the rows measured are the ones shown.
  await expect(tick(page, "Buy paint")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#status")).toHaveText("");
  await expect(row(page, "Buy brushes").locator(".tasks-links")).toHaveCount(0);
  expect(await top("Buy brushes")).toBe(brushes);
  // Once it settles, with the paint bought, the brushes are all Paint walls waits on.
  await page.clock.runFor(3500);
  await expect(titles(list(page, "To do"))).toHaveText(["Buy brushes", "Buy tape"]);
  await expect(row(page, "Buy brushes").locator(".tasks-unlocks")).toHaveText(
    "unlocks Paint walls"
  );
  // Ticked, the row keeps saying what it unlocked, and its title stays where it was.
  const settled = await top("Buy brushes");
  await tick(page, "Buy brushes").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await expect(row(page, "Buy brushes").locator(".tasks-unlocks")).toHaveText(
    "unlocks Paint walls"
  );
  expect(await top("Buy brushes")).toBe(settled);

  // A task being edited keeps the line it was opened with: a step added under Unlocks does not
  // move the title field.
  await page.clock.runFor(3500);
  await openEditor(page, "Buy tape");
  const title = page.locator(".tasks-editor-title");
  const opened = await title.evaluate((el) => el.getBoundingClientRect().top);
  const unlocksField = page.getByRole("combobox", { name: "Unlocks" });
  await unlocksField.fill("Tape edges");
  await page.getByRole("option", { name: "Add “Tape edges”" }).click();
  await expect(page.getByRole("list", { name: "Unlocks" }).locator(".tasks-tag-chip")).toHaveText([
    "Tape edges",
  ]);
  expect(await title.evaluate((el) => el.getBoundingClientRect().top)).toBe(opened);
  await page.getByRole("button", { name: "Close editor" }).click();
  await expect(row(page, "Buy tape").locator(".tasks-unlocks")).toHaveText("unlocks Tape edges");
});

test("a ready task moves with the arrow keys on its handle, and to the top from its editor", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo", "Charlie");
  await page.locator("#add-input").blur();
  const handle = row(page, "Charlie").getByRole("button", { name: "Move Charlie" });
  await expect(handle).toHaveAttribute("aria-keyshortcuts", "ArrowUp ArrowDown");
  await handle.focus();
  await page.keyboard.press("ArrowUp");
  await expect(titles(list(page, "To do"))).toHaveText(["Alpha", "Charlie", "Bravo"]);
  // Focus stays on the handle, so the task can be moved again at once.
  await expect(handle).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(titles(list(page, "To do"))).toHaveText(["Charlie", "Alpha", "Bravo"]);
  await page.keyboard.press("ArrowDown");
  await expect(titles(list(page, "To do"))).toHaveText(["Alpha", "Charlie", "Bravo"]);
  await expect(handle).toBeFocused();

  await openEditor(page, "Bravo");
  await page.getByRole("button", { name: "Move to top" }).click();
  // At the top now, it cannot go further.
  await expect(page.getByRole("button", { name: "Move to top" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await page.keyboard.press("Escape");
  await expect(titles(list(page, "To do"))).toHaveText(["Bravo", "Alpha", "Charlie"]);

  // A task ticked out of order holds back what comes after it: the move stops and says why.
  await addTasks(page, "Order tiles");
  await openEditor(page, "Order tiles");
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await addTasks(page, "Collect tiles", "Lay tiles");
  await page.locator("#add-input").press("Backspace");
  await page.locator("#add-input").blur();
  await tick(page, "Collect tiles").click();
  await page.clock.runFor(3500);
  await expect(titles(list(page, "To do"))).toHaveText([
    "Bravo",
    "Alpha",
    "Charlie",
    "Order tiles",
    "Lay tiles",
  ]);
  const lay = row(page, "Lay tiles").getByRole("button", { name: "Move Lay tiles" });
  await lay.focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#status")).toHaveText("Lay tiles needs Order tiles");
  await expect(lay).toBeFocused();
  await openEditor(page, "Lay tiles");
  await page.getByRole("button", { name: "Move to top" }).click();
  await expect(page.locator(".tasks-editor-message")).toHaveText("Needs Order tiles");
  await page.keyboard.press("Escape");
  await expect(titles(list(page, "To do")).last()).toHaveText("Lay tiles");
});

for (const width of [375, 1024])
  test(`opening a task keeps its tick box in place, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/Tools/tasks/");
    await addTasks(page, "Prepare", "Ready one", "Done one");
    await openEditor(page, "Prepare");
    await page.getByRole("button", { name: "Add a chain of steps" }).click();
    await addTasks(page, "Blocked one");
    await page.locator("#add-input").press("Backspace");
    await page.locator("#add-input").blur();
    await tick(page, "Done one").click();
    await page.clock.runFor(3500);
    await page.locator(".tasks-fold", { hasText: "Done" }).click();
    await expect(row(page, "Blocked one").locator(".tasks-needs")).toHaveText("needs Prepare");

    /** Where a row's parts are, in page coordinates, closed or with its editor open. */
    const measure = (title: string) =>
      row(page, title)
        .or(page.locator(".tasks-row[data-editing]"))
        .first()
        .evaluate((li) => {
          const box = (e: Element) => {
            const r = e.getBoundingClientRect();
            return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
          };
          const font = (e: Element) => {
            const s = getComputedStyle(e);
            return [s.fontFamily, s.fontSize, s.fontWeight, s.fontStyle, s.lineHeight].join(" ");
          };
          const tick = box(li.querySelector(".tasks-box")!);
          const text = li.querySelector<HTMLElement>(".tasks-editor-title, .tasks-text")!;
          const s = getComputedStyle(text);
          const r = text.getBoundingClientRect();
          // Where the label's line starts: the closed title's box, or the field's content box.
          const label = {
            x: r.left + scrollX + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft),
            y: r.top + scrollY + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop),
          };
          return { tick, label, font: font(text) };
        });

    for (const title of ["Ready one", "Blocked one", "Done one"]) {
      const closed = await measure(title);
      await openEditor(page, title);
      const open = await measure(title);
      const at = `${title} at ${width}px`;
      expect(open.font, at).toBe(closed.font);
      for (const key of ["x", "y", "width", "height"] as const)
        expect(Math.abs(open.tick[key] - closed.tick[key]), `${at}: tick ${key}`).toBeLessThan(0.5);
      for (const key of ["x", "y"] as const)
        expect(Math.abs(open.label[key] - closed.label[key]), `${at}: label ${key}`).toBeLessThan(
          0.5
        );
      await page.getByRole("button", { name: "Close editor" }).click();
      await expect(page.locator(".tasks-editor")).toHaveCount(0);
    }
  });

test("a row is its handle, tick box, title and ✕; ✕ asks, then deletes, here and in All projects", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Alpha", "Bravo", "Charlie");
  await openEditor(page, "Bravo");
  const needs = page.getByRole("combobox", { name: "Needs" });
  await needs.fill("Alpha");
  await needs.press("Enter");
  await expect(async () => {
    await page.keyboard.press("Escape");
    await expect(page.locator(".tasks-editor")).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await expect(titles(list(page, "Blocked"))).toHaveText(["Bravo"]);
  // The handle starts a ready row; on a blocked row its place is kept, so the tick boxes line up.
  const parts = (title: string) =>
    row(page, title).evaluate((li) =>
      [...li.children].map((c) => c.className + ("off" in (c as HTMLElement).dataset ? " off" : ""))
    );
  expect(await parts("Alpha")).toEqual([
    "tasks-handle",
    "tasks-tick",
    "tasks-title",
    "tasks-delete",
  ]);
  expect(await parts("Bravo")).toEqual([
    "tasks-handle off",
    "tasks-tick",
    "tasks-title",
    "tasks-delete",
  ]);
  const blocked = page.locator(".tasks-fold", { hasText: "Blocked" });
  if ((await blocked.getAttribute("aria-expanded")) === "false") await blocked.click();
  const left = async (title: string) => (await tick(page, title).boundingBox())!.x;
  expect(await left("Bravo")).toBe(await left("Alpha"));

  // Cancel keeps the task.
  await row(page, "Charlie").getByRole("button", { name: "Delete Charlie" }).click();
  await expect(page.locator("dialog")).toContainText("Delete “Charlie”? This cannot be undone.");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Charlie")).toHaveCount(1);

  // Deleting frees what waited on it, and focus goes to the row below.
  await row(page, "Alpha").getByRole("button", { name: "Delete Alpha" }).click();
  await expect(page.locator("dialog")).toContainText("Delete “Alpha”?");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, "Alpha")).toHaveCount(0);
  await expect(titles(list(page, "To do"))).toHaveText(["Bravo", "Charlie"]);
  await expect(row(page, "Charlie").locator(".tasks-title")).toBeFocused();

  // An open editor on another task is saved and closed by the tap, not deleted with it. The
  // save lands while the button is still held, and the redraw it brings waits for the release,
  // so the tap is not lost with the button it pressed.
  await openEditor(page, "Bravo");
  await page.locator(".tasks-editor-title").fill("Bravo two");
  const x = (await row(page, "Charlie")
    .getByRole("button", { name: "Delete Charlie" })
    .boundingBox())!;
  await page.mouse.move(x.x + x.width / 2, x.y + x.height / 2);
  await page.mouse.down();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>((done) => {
            const open = indexedDB.open("tools-tasks");
            open.onsuccess = () => {
              const db = open.result;
              const names = [...db.objectStoreNames];
              const req = db.transaction(names[0]).objectStore(names[0]).getAll();
              req.onsuccess = () => done(JSON.stringify(req.result));
            };
          })
      )
    )
    .toContain("Bravo two");
  // The redraw comes once the save resolves, a moment after it is stored.
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, "Charlie")).toHaveCount(0);
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(titles(list(page, "To do"))).toHaveText(["Bravo two"]);

  // All projects deletes from the project the row belongs to.
  await menu(page, "New project…");
  await page.locator("dialog textarea").fill("Home");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await addTasks(page, "Order tiles");
  await menu(page, "All projects");
  await row(page, "Bravo two").getByRole("button", { name: "Delete Bravo two" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, "Bravo two")).toHaveCount(0);
  await page.reload();
  await expect(titles(page.locator("main"))).toHaveText(["Order tiles"]);
});

test('a title is centred on its tick box, alone or over "needs …" or "unlocks …", and stays put when opened', async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Buy paint");
  await openEditor(page, "Buy paint");
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await addTasks(page, "Hang pictures");
  await page.locator("#add-input").blur();
  await expect(row(page, "Hang pictures").locator(".tasks-needs")).toHaveText("needs Buy paint");
  await expect(row(page, "Buy paint").locator(".tasks-unlocks")).toHaveText(
    "unlocks Hang pictures"
  );
  // A lone title is centred on the tick box; with "needs …" under it, the two lines are. Opening
  // the task leaves the title where it was.
  const centres = (title: string) =>
    row(page, title).evaluate((li) => {
      const box = li.querySelector(".tasks-box")!.getBoundingClientRect();
      const text = li.querySelector(".tasks-text")!.getBoundingClientRect();
      const after = li.querySelector(".tasks-links")?.getBoundingClientRect();
      const bottom = after ? after.bottom : text.bottom;
      return { box: box.top + box.height / 2, lines: (text.top + bottom) / 2, title: text.top };
    });
  for (const title of ["Buy paint", "Hang pictures"]) {
    const closed = await centres(title);
    expect(Math.abs(closed.lines - closed.box)).toBeLessThanOrEqual(1);
    await openEditor(page, title);
    const open = await page.locator(".tasks-editor-title").evaluate((field) => {
      const r = field.getBoundingClientRect();
      return r.top + Number.parseFloat(getComputedStyle(field).paddingTop);
    });
    expect(Math.abs(open - closed.title)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".tasks-editor")).toHaveCount(0);
  }
});

test("a long title in “after …” takes a line above the field, which keeps its full width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/Tools/tasks/");
  const field = page.locator("#add-input");
  const plain = await field.evaluate((el) => el.getBoundingClientRect().width);
  const long = "Insulate the cellar walls before the first frost of winter";
  await addTasks(page, long);
  await openEditor(page, long);
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await expect(page.locator("#tag-text")).toHaveText(`chain after ${long}`);
  const box = (sel: string) =>
    page.locator(sel).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, width: r.width };
    });
  const tag = await box("#tag");
  const input = await box("#add-input");
  expect(input.width).toBe(plain);
  expect(tag.bottom).toBeLessThanOrEqual(input.top);
  // The list makes room for the taller bar, so its last row is not hidden under it.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = await box("#bottom");
  const last = await row(page, long).evaluate((el) => el.getBoundingClientRect().bottom);
  expect(last).toBeLessThanOrEqual(bar.top);
});

test("the editor's buttons fit side by side on a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Prime", "Sand");
  await page.locator("#add-input").blur();
  await openEditor(page, "Sand");
  // Move to top is shown: Sand is a ready task listed with another.
  await expect(page.getByRole("button", { name: "Move to top" })).toBeVisible();
  const fit = await page.locator(".tasks-editor-actions").evaluate((row) => {
    const box = row.getBoundingClientRect();
    return [...row.children].every((c) => {
      const r = c.getBoundingClientRect();
      return (
        r.left >= box.left - 0.5 &&
        r.right <= box.right + 0.5 &&
        r.top === box.top + (box.height - r.height) / 2
      );
    });
  });
  expect(fit).toBe(true);
});

test("the header stays at the top of a list scrolled far down", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/Tools/tasks/");
  await addTasks(page, ...Array.from({ length: 20 }, (_, i) => `Step ${i + 1}`));
  await page.locator("#add-input").blur();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const top = await page
    .locator("[data-tools-header]")
    .evaluate((h) => h.getBoundingClientRect().top);
  expect(top).toBe(0);
  await expect(page.getByRole("button", { name: "Help" })).toBeInViewport();
});

test("chips that do not fit wrap onto more lines, none cut off", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Insulate the cellar walls");
  await page.locator("#add-input").blur();
  await openEditor(page, "Insulate the cellar walls");
  const unlocks = page.getByRole("combobox", { name: "Unlocks" });
  for (const step of ["Fit the vapour barrier", "Hang the plasterboard", "Tape the joints"]) {
    await unlocks.fill(step);
    await unlocks.press("Enter");
  }
  await expect(page.getByRole("list", { name: "Unlocks" }).locator(".tasks-tag-chip")).toHaveCount(
    3
  );
  const shown = await page.locator(".tasks-editor-unlocks .tasks-tag-field").evaluate((field) => {
    const box = field.getBoundingClientRect();
    const inside = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left >= box.left - 0.5 && r.right <= box.right + 0.5;
    };
    const chips = [...field.querySelectorAll(".tasks-tag-chip")];
    const tops = new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top)));
    return {
      head: inside(field.querySelector(".tasks-chip-head")!),
      chips: chips.every(inside),
      lines: tops.size,
    };
  });
  expect(shown.head).toBe(true);
  expect(shown.chips).toBe(true);
  expect(shown.lines).toBeGreaterThan(1);
});

test("a long title keeps the line, and the note follows only when the title leaves room", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Short title");
  await openEditor(page, "Short title");
  await page.locator(".tasks-editor-note").fill("follows the title");
  await page.keyboard.press("Escape");
  const short = row(page, "Short title");
  await expect(short.locator(".tasks-row-note")).toHaveText("follows the title");
  expect(
    await short.locator(".tasks-row-note").evaluate((el) => el.getBoundingClientRect().width)
  ).toBeGreaterThan(20);

  const long = "A title long enough to fill the whole task line on its own without sharing";
  await openEditor(page, "Short title");
  await page.locator(".tasks-editor-title").fill(long);
  await page.locator(".tasks-editor-note").fill("a long note that must not take part of the line");
  await page.keyboard.press("Escape");
  // Polled: the saves redraw the list, and a row replaced while it is measured reads as empty.
  await expect
    .poll(() =>
      row(page, long).evaluate((li) => {
        const title = li.querySelector<HTMLElement>(".tasks-text")!;
        const note = li.querySelector<HTMLElement>(".tasks-row-note");
        return {
          cut: title.scrollWidth > title.clientWidth + 1,
          noteHidden: !!note && note.getBoundingClientRect().width < 1,
        };
      })
    )
    .toEqual({ cut: true, noteHidden: true });
});

test("a reload keeps projects and the view; export then import adds numbered copies", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Fix the gate");
  await menu(page, "New project…");
  const name = page.locator("dialog textarea");
  await name.fill("Home");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await addTasks(page, "Order tiles");

  await page.reload();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await expect(titles(list(page, "To do"))).toHaveText(["Order tiles"]);

  // All projects shows what is ready everywhere, under each project's name.
  await menu(page, "All projects");
  await expect(page.locator(".tasks-group-name")).toHaveText(["Home", "Tasks"]);
  await expect(page.locator("#add-form")).toBeHidden();

  await page.locator("#project-button").click();
  const downloading = page.waitForEvent("download");
  await page.locator("#project-menu .ui-menu-item", { hasText: "Export" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^tasks-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();
  const exported = JSON.parse(await readFile(file, "utf8"));
  expect(exported).toMatchObject({ format: "tools-tasks", version: 1 });
  expect(exported.projects).toHaveLength(2);

  const choosing = page.waitForEvent("filechooser");
  await menu(page, "Import…");
  await (await choosing).setFiles(file);
  // The import opens the first project it added; names already taken are numbered.
  await expect(page.locator("#project-name")).toHaveText(/^(Home|Tasks) \(2\)$/);
  await page.locator("#project-button").click();
  await expect(page.locator("#project-menu .tasks-menu-text")).toContainText([
    "All projects",
    "Home",
    "Home (2)",
    "Tasks",
    "Tasks (2)",
  ]);
  await page.keyboard.press("Escape");
});

test("tags filter with AND, including Done, and suggest tags already used", async ({ page }) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Run circuits", "Insulate the cellar", "Hang the door");
  await page.locator("#add-input").blur();

  await openEditor(page, "Run circuits");
  const tag = page.getByRole("combobox", { name: "Add a tag" });
  await tag.fill("electrical");
  await tag.press("Enter");
  await expect(page.locator(".tasks-editor-tags .tasks-editor-link-name")).toHaveText([
    "electrical",
  ]);
  // Read in the page, from rows still in it: a save redraws the list, and a row replaced while it
  // is measured reads as zero.
  const place = () =>
    page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().toJSON();
      const row = [...document.querySelectorAll(".tasks-row")].find(
        (r) => r.querySelector(".tasks-text")?.textContent === "Insulate the cellar"
      )!;
      return {
        field: box(".tasks-editor-tags .tasks-tag-field") as DOMRect,
        row: row.getBoundingClientRect().toJSON() as DOMRect,
      };
    });
  const before = await place();
  await tag.fill("cellar");
  await tag.press("Enter");
  await expect(page.locator(".tasks-editor-tags .tasks-editor-link-name")).toHaveText([
    "electrical",
    "cellar",
  ]);
  const after = await place();
  // A new chip stays inside the field, so the field and the rows below it do not move.
  expect(after.field.height).toBe(before.field.height);
  expect(after.field.y).toBe(before.field.y);
  expect(after.row.y).toBe(before.row.y);
  await page.getByRole("button", { name: "Close editor" }).click();
  await expect(row(page, "Run circuits").locator(".tasks-row-tag")).toHaveText([
    "electrical",
    "cellar",
  ]);
  // The tags close the title line, centred on the tick box like the title.
  const line = await row(page, "Run circuits").evaluate((li) => {
    const mid = (sel: string) => {
      const r = li.querySelector(sel)!.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    const text = li.querySelector(".tasks-text")!.getBoundingClientRect();
    const tags = li.querySelector(".tasks-row-tags")!.getBoundingClientRect();
    return { box: mid(".tasks-box"), tags: mid(".tasks-row-tags"), after: tags.left > text.right };
  });
  expect(Math.abs(line.tags - line.box)).toBeLessThanOrEqual(1);
  expect(line.after).toBe(true);
  expect(await row(page, "Run circuits").evaluate((el) => el.getBoundingClientRect().height)).toBe(
    await row(page, "Hang the door").evaluate((el) => el.getBoundingClientRect().height)
  );

  // Focusing the empty field lists every tag already used, and typing narrows it.
  await openEditor(page, "Insulate the cellar");
  await tag.focus();
  await expect(page.getByRole("option", { name: "electrical" })).toBeVisible();
  await expect(page.getByRole("option", { name: "cellar" })).toBeVisible();
  await tag.fill("elec");
  await expect(page.getByRole("option", { name: "electrical" })).toBeVisible();
  await expect(page.locator(".tasks-tag-match")).toHaveText("elec");
  await expect(page.getByRole("option", { name: "cellar" })).toBeHidden();
  await tag.press("Enter");
  await expect(page.locator(".tasks-editor-tags .tasks-editor-link-name")).toHaveText([
    "electrical",
  ]);
  await page.getByRole("button", { name: "Close editor" }).click();

  // Leaving the field keeps the tag that was typed, and a tap outside closes the editor.
  await openEditor(page, "Hang the door");
  await tag.fill("plumbing");
  await tag.blur();
  await expect(page.locator(".tasks-editor-tags .tasks-editor-link-name")).toHaveText(["plumbing"]);
  await page.locator(".tasks-row[data-editing] .tasks-tick").click();
  await expect(page.locator(".tasks-editor")).toBeVisible();
  await page.locator(".tasks-fold", { hasText: "To do" }).click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await page.locator(".tasks-fold", { hasText: "To do" }).click();

  await page.locator("#tags-button").click();
  await expect(page.locator("#tags-menu .ui-menu-label")).toHaveText("Filter tasks by tag");
  await page.locator("#tags-menu").getByRole("checkbox", { name: "cellar" }).click();
  await expect(titles(list(page, "To do"))).toHaveText(["Run circuits"]);
  // The menu stays open, so a second tag can be added. Both are required.
  await page.locator("#tags-menu").getByRole("checkbox", { name: "electrical" }).click();
  await expect(page.locator("#tags-button-label")).toHaveText("cellar, electrical");
  await expect(titles(list(page, "To do"))).toHaveText(["Run circuits"]);
  // A narrow header cuts the names short and stays one line.
  await page.setViewportSize({ width: 320, height: 700 });
  const narrow = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
    return {
      fit: header.scrollWidth <= header.clientWidth && header.offsetHeight < 60,
      label: document.getElementById("tags-button-label")!.textContent,
    };
  });
  expect(narrow.fit).toBe(true);
  expect(narrow.label).toBe("cellar, electrical");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator("#tags-menu").getByRole("checkbox", { name: "cellar" }).click();
  await expect(titles(list(page, "To do"))).toHaveText(["Run circuits", "Insulate the cellar"]);
  await page.keyboard.press("Escape");

  await tick(page, "Run circuits").click();
  await page.clock.runFor(3500);
  await expect(titles(list(page, "To do"))).toHaveText(["Insulate the cellar"]);
  await page.locator(".tasks-fold", { hasText: "Done" }).click();
  await expect(titles(list(page, "Done"))).toHaveText(["Run circuits"]);

  // A task added while the filter is on is given the chosen tags, so it stays in the list.
  await addTasks(page, "Lay cable");
  await expect(row(page, "Lay cable").locator(".tasks-row-tag")).toHaveText(["electrical"]);
  await expect(titles(list(page, "To do"))).toHaveText(["Insulate the cellar", "Lay cable"]);

  // Rename changes the tag on every task and keeps the filter; Delete takes it off every task.
  await page.locator("#tags-button").click();
  await page.getByRole("button", { name: "Rename electrical" }).click();
  await page.locator("dialog textarea").fill("wiring");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.locator("#tags-button-label")).toHaveText("wiring");
  await expect(row(page, "Lay cable").locator(".tasks-row-tag")).toHaveText(["wiring"]);
  await page.locator("#tags-button").click();
  await page.getByRole("button", { name: "Delete cellar" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, "Run circuits").locator(".tasks-row-tag")).toHaveText(["wiring"]);

  await page.setViewportSize({ width: 320, height: 700 });
  const fit = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
    return (
      header.scrollWidth <= header.clientWidth &&
      header.offsetHeight < 60 &&
      document.documentElement.scrollWidth <= innerWidth
    );
  });
  expect(fit).toBe(true);
});

test("the header fits from 320px to 1280px, the name cut short, with no sideways scroll", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Measure the room");
  await menu(page, "Rename…");
  await page
    .locator("dialog textarea")
    // Too long for the room at 480px, with a wide margin at 640px whatever the system font.
    .fill("A long project name for the kitchen garden");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator("#project-name")).toContainText("A long project");
  for (const width of [320, 360, 390, 425, 426, 480, 640, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    const fit = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>("[data-tools-header]")!;
      const name = document.getElementById("project-name")!;
      const end = document.querySelector(".ui-header-end")!.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth <= innerWidth,
        header: header.scrollWidth <= header.clientWidth && header.offsetHeight < 60,
        end: end.right <= innerWidth,
        // Cut short with an ellipsis, wherever it does not fit.
        cut:
          getComputedStyle(name).textOverflow === "ellipsis" && name.scrollWidth > name.clientWidth,
        words: getComputedStyle(document.querySelector(".ui-app-name")!).position !== "absolute",
      };
    });
    expect(fit, `at ${width}px`).toEqual({
      page: true,
      header: true,
      end: true,
      cut: width <= 480,
      words: width > 425,
    });
  }
});

test("Tasks has no automated WCAG A/AA violations in either theme", async ({ page }) => {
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
  await page.goto("/Tools/tasks/");
  await scan("an empty project");
  await addTasks(page, "Buy paint");
  await openEditor(page, "Buy paint");
  await page.getByRole("button", { name: "Add a chain of steps" }).click();
  await addTasks(page, "Paint walls");
  await page.locator("#add-input").press("Backspace");
  await addTasks(page, "Call the landlord");
  await page.locator("#add-input").blur();
  await tick(page, "Call the landlord").click();
  await expect(page.locator("#status")).toHaveText("");
  await page.clock.runFor(3500);
  await page.locator(".tasks-fold", { hasText: "Done" }).click();
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await scan("To do, Blocked and Done with the status line");
  await page.clock.runFor(3500);
  await openEditor(page, "Paint walls");
  await page.getByRole("combobox", { name: "Needs" }).focus();
  await expect(page.getByRole("listbox", { name: "Tasks" })).toBeVisible();
  await scan("the editor with its after list open");
  await menu(page, "New project…");
  await page.getByRole("button", { name: "Create" }).click();
  await menu(page, "All projects");
  await expect(page.locator(".tasks-group-name")).toHaveText(["Tasks"]);
  await scan("All projects");
});
