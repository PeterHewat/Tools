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

/** The rows of one list ("Ready", "Blocked", "Done", "Goal"), by their task's title. */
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

test("After… refuses a loop and adds a forgotten step; Focus shows what stands in the way", async ({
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
  await expect(page.getByRole("list", { name: "Comes after" })).toContainText("Buy sandpaper");
  await page.keyboard.press("Escape");
  await expect(page.locator(".tasks-editor")).toHaveCount(0);
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy sandpaper"]);
  await expect(count(page, "Blocked")).toHaveText("2");

  // Focus: the goal pinned, and only what still stands in its way.
  await addTasks(page, "Call the landlord");
  await page.locator("#add-input").blur();
  await page.locator(".tasks-fold", { hasText: "Blocked" }).click();
  await openEditor(page, "Paint walls");
  await page.getByRole("button", { name: "Focus" }).click();
  await expect(titles(list(page, "Goal"))).toHaveText(["Paint walls"]);
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy sandpaper"]);
  await expect(titles(list(page, "Blocked"))).toHaveText(["Sand walls"]);
  await expect(page.locator("main")).not.toContainText("Call the landlord");
  // A task added without a tag here is one the goal comes after.
  await addTasks(page, "Buy rollers");
  await page.locator("#add-input").blur();
  await expect(titles(list(page, "Ready"))).toHaveText(["Buy sandpaper", "Buy rollers"]);
  await page.getByRole("button", { name: "Close goal" }).click();
  await expect(list(page, "Goal")).toHaveCount(0);
  await expect(titles(list(page, "Ready"))).toHaveText([
    "Buy sandpaper",
    "Buy rollers",
    "Call the landlord",
  ]);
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
  await openEditor(page, "Order tiles");
  await page.getByRole("button", { name: "Focus" }).click();
  await expect(titles(list(page, "Goal"))).toHaveText(["Order tiles"]);

  await page.reload();
  await expect(page.locator("#project-name")).toHaveText("Home");
  await expect(titles(list(page, "Goal"))).toHaveText(["Order tiles"]);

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
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Focus" }).click();
  await scan("the Goal view");
  await menu(page, "New project…");
  await page.getByRole("button", { name: "Create" }).click();
  await menu(page, "All projects");
  await expect(page.locator(".tasks-group-name")).toHaveText(["Tasks"]);
  await scan("All projects");
});
