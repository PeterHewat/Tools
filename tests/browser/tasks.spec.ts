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

/** The rows of one list ("Ready", "Blocked", "Done"), by their task's title. */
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
  // Add next step tags the field: each task typed comes after the one before.
  await openEditor(page, "Buy paint");
  await page.getByRole("button", { name: "Add next step" }).click();
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(page.locator("#tag-text")).toHaveText("after Buy paint");
  await expect(page.locator("#add-input")).toBeFocused();
  await addTasks(page, "Paint walls", "Hang pictures");
  await expect(page.locator("#tag-text")).toHaveText("after Hang pictures");
  // While the field has focus, the chain stays shown where it was put.
  await expect(titles(list(page, "Ready"))).toHaveText([
    "Buy paint",
    "Paint walls",
    "Hang pictures",
  ]);
  await expect(row(page, "Hang pictures").locator(".tasks-after")).toHaveText("after Paint walls");
  // Backspace in the empty field removes the tag.
  await page.locator("#add-input").press("Backspace");
  await expect(page.locator("#tag")).toBeHidden();
  await page.locator("#add-input").blur();
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy paint"]);
  await expect(count(page, "Blocked")).toHaveText("2");

  // A tick says what it unlocked, and the row stays where it is until the view settles.
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await expect(tick(page, "Buy paint")).toHaveAttribute("aria-checked", "true");
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy paint"]);
  // Ticking it again undoes the tick.
  await tick(page, "Buy paint").click();
  await expect(tick(page, "Buy paint")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("#status")).toHaveText("Waiting again for Buy paint: Paint walls");
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await page.clock.runFor(2000);
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy paint"]);
  await page.clock.runFor(1500);
  await expect(titles(list(page, "Ready"))).toHaveText(["Paint walls"]);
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
  const editor = list(page, "Ready").locator(".tasks-editor");
  await expect(editor).toBeVisible();
  await expect(page.locator(".tasks-editor-title")).toBeFocused();
  await expect(page.locator(".tasks-editor-title")).toHaveValue("Prime");
  await page.locator(".tasks-editor-title").press("Escape");
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(titles(list(page, "Ready"))).toHaveText(["Sand"]);
  await expect(count(page, "Done")).toHaveText("1");
});

test("After… refuses a loop and adds a forgotten step; the editor lists and removes links", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Sand walls");
  await openEditor(page, "Sand walls");
  await page.getByRole("button", { name: "Add next step" }).click();
  await addTasks(page, "Paint walls");
  // Without the tag, what is typed next is ready.
  await page.locator("#add-input").press("Backspace");
  await page.locator("#add-input").blur();

  // A task that comes after this one cannot be picked.
  await openEditor(page, "Sand walls");
  await page.getByRole("button", { name: "After…" }).click();
  const search = page.getByRole("combobox", { name: "Comes after" });
  await expect(search).toBeFocused();
  const option = page.getByRole("option", { name: /Paint walls/ });
  await expect(option).toHaveAttribute("aria-disabled", "true");
  await expect(option).toContainText("comes after this");
  // A forgotten step goes directly above, and this task comes after it.
  await search.fill("Buy sandpaper");
  await page.getByRole("option", { name: "Add “Buy sandpaper”" }).click();
  const links = page.getByRole("list", { name: "Comes after" });
  await expect(links).toContainText("Buy sandpaper");
  await page.keyboard.press("Escape");
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy sandpaper"]);
  await expect(count(page, "Blocked")).toHaveText("2");

  // The link is listed in the editor, and removing it makes the task ready again.
  await page.locator(".tasks-fold", { hasText: "Blocked" }).click();
  await openEditor(page, "Sand walls");
  await page.getByRole("button", { name: "Remove: after Buy sandpaper" }).click();
  await expect(links).toBeHidden();
  await page.getByRole("button", { name: "Close editor" }).click();
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy sandpaper", "Sand walls"]);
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
  await expect(titles(list(page, "Ready"))).toHaveText(["Alpha", "Charlie", "Bravo"]);
  // Focus stays on the handle, so the task can be moved again at once.
  await expect(handle).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(titles(list(page, "Ready"))).toHaveText(["Charlie", "Alpha", "Bravo"]);
  await page.keyboard.press("ArrowDown");
  await expect(titles(list(page, "Ready"))).toHaveText(["Alpha", "Charlie", "Bravo"]);
  await expect(handle).toBeFocused();

  await openEditor(page, "Bravo");
  await page.getByRole("button", { name: "Move to top" }).click();
  // At the top now, it cannot go further.
  await expect(page.getByRole("button", { name: "Move to top" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await page.keyboard.press("Escape");
  await expect(titles(list(page, "Ready"))).toHaveText(["Bravo", "Alpha", "Charlie"]);

  // A task ticked out of order holds back what comes after it: the move stops and says why.
  await addTasks(page, "Order tiles");
  await openEditor(page, "Order tiles");
  await page.getByRole("button", { name: "Add next step" }).click();
  await addTasks(page, "Collect tiles", "Lay tiles");
  await page.locator("#add-input").press("Backspace");
  await page.locator("#add-input").blur();
  await page.locator(".tasks-fold", { hasText: "Blocked" }).click();
  await tick(page, "Collect tiles").click();
  await page.clock.runFor(3500);
  await expect(titles(list(page, "Ready"))).toHaveText([
    "Bravo",
    "Alpha",
    "Charlie",
    "Order tiles",
    "Lay tiles",
  ]);
  const lay = row(page, "Lay tiles").getByRole("button", { name: "Move Lay tiles" });
  await lay.focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#status")).toHaveText("Lay tiles comes after Order tiles");
  await expect(lay).toBeFocused();
  await openEditor(page, "Lay tiles");
  await page.getByRole("button", { name: "Move to top" }).click();
  await expect(page.locator(".tasks-editor-message")).toHaveText("Comes after Order tiles");
  await page.keyboard.press("Escape");
  await expect(titles(list(page, "Ready")).last()).toHaveText("Lay tiles");
});

for (const width of [375, 1024])
  test(`opening a task moves neither its tick box nor its title, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/Tools/tasks/");
    await addTasks(page, "Prepare", "Ready one", "Done one");
    await openEditor(page, "Prepare");
    await page.getByRole("button", { name: "Add next step" }).click();
    await addTasks(page, "Blocked one");
    await page.locator("#add-input").press("Backspace");
    await page.locator("#add-input").blur();
    await tick(page, "Done one").click();
    await page.clock.runFor(3500);
    for (const section of ["Blocked", "Done"])
      await page.locator(".tasks-fold", { hasText: section }).click();
    await expect(row(page, "Blocked one").locator(".tasks-after")).toHaveText("after Prepare");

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
          const field = li.querySelector<HTMLTextAreaElement>(".tasks-editor-title");
          if (!field) {
            // The title's first line: the text's line box, and the glyphs in it.
            const text = li.querySelector(".tasks-text")!;
            const range = document.createRange();
            range.selectNodeContents(text);
            const glyphs = range.getClientRects()[0];
            const line = box(text);
            return {
              tick,
              text: { x: line.x, y: line.y, height: parseFloat(getComputedStyle(text).lineHeight) },
              glyphs: { x: glyphs.left + scrollX, height: glyphs.height },
              font: font(text),
              end: box(li.querySelector(".tasks-handle")!),
            };
          }
          // A field's text starts at its content box, which is one line high, so it sits in
          // the same line box as the title did.
          const s = getComputedStyle(field);
          const f = box(field);
          const left = parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft);
          const top = parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop);
          const content =
            f.height - top - parseFloat(s.borderBottomWidth) - parseFloat(s.paddingBottom);
          return {
            tick,
            text: { x: f.x + left, y: f.y + top, height: content },
            glyphs: null,
            font: font(field),
            end: box(li.querySelector(".tasks-editor-close")!),
          };
        });

    for (const title of ["Ready one", "Blocked one", "Done one"]) {
      const closed = await measure(title);
      await openEditor(page, title);
      const open = await measure(title);
      const at = `${title} at ${width}px`;
      expect(open.font, at).toBe(closed.font);
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(open.tick[key] - closed.tick[key]), `${at}: tick ${key}`).toBeLessThan(0.5);
        expect(Math.abs(open.end[key] - closed.end[key]), `${at}: close ${key}`).toBeLessThan(0.5);
      }
      for (const key of ["x", "y", "height"] as const)
        expect(Math.abs(open.text[key] - closed.text[key]), `${at}: title ${key}`).toBeLessThan(
          0.5
        );
      // The glyphs start where the line box does, as they do in the field.
      expect(Math.abs(closed.glyphs!.x - closed.text.x)).toBeLessThan(0.5);
      await page.getByRole("button", { name: "Close editor" }).click();
      await expect(page.locator(".tasks-editor")).toHaveCount(0);
    }
  });

test("a reload keeps projects and the view; export then import adds numbered copies", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Fix the gate");
  await menu(page, "New project…");
  const name = page.locator("dialog input");
  await name.fill("Home");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await addTasks(page, "Order tiles");

  await page.reload();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await expect(titles(list(page, "Ready"))).toHaveText(["Order tiles"]);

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

test("the header fits from 320px to 1280px, the name cut short, with no sideways scroll", async ({
  page,
}) => {
  await page.goto("/Tools/tasks/");
  await addTasks(page, "Measure the room");
  await menu(page, "Rename…");
  await page
    .locator("dialog input")
    .fill("A very long project name for the kitchen and the garden");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator("#project-name")).toContainText("A very long");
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
      cut: width <= 640,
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
  await page.getByRole("button", { name: "Add next step" }).click();
  await addTasks(page, "Paint walls");
  await page.locator("#add-input").press("Backspace");
  await addTasks(page, "Call the landlord");
  await page.locator("#add-input").blur();
  await tick(page, "Call the landlord").click();
  await expect(page.locator("#status")).toHaveText("");
  await page.clock.runFor(3500);
  for (const section of ["Blocked", "Done"])
    await page.locator(".tasks-fold", { hasText: section }).click();
  await tick(page, "Buy paint").click();
  await expect(page.locator("#status")).toHaveText("Unlocked: Paint walls");
  await scan("Ready, Blocked and Done with the status line");
  await page.clock.runFor(3500);
  await openEditor(page, "Paint walls");
  await page.getByRole("button", { name: "After…" }).click();
  await scan("the editor with After…");
  await menu(page, "New project…");
  await page.getByRole("button", { name: "Create" }).click();
  await menu(page, "All projects");
  await expect(page.locator(".tasks-group-name")).toHaveText(["Tasks"]);
  await scan("All projects");
});
