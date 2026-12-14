import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { bencode } from "../../apps/magnet/src/lib/fixtures/encode.js";
import { findApp } from "../../packages/catalog/src/index.js";

const V1 = "c12fe1c06bba254a9dc9f519b335aa7c1367a88a";
const V1_32 = "YEX6DQDLXISUVHOJ6UM3GNNKPQJWPKEK";
const V2 = "d8dd32ac93357c368556af3ac1d95c9d76bd0dff6fa9833ecdac3d53134efabb";
const FIXTURES = "apps/magnet/src/lib/fixtures/";
const LEAVES = "d2474e86c95b19b8bcfdb92bc12c9d44667cfa36";

async function openTorrent(page: Page, file: string, button = "#open-torrent") {
  const chooser = page.waitForEvent("filechooser");
  await page.locator(button).click();
  await (await chooser).setFiles(FIXTURES + file);
}

/** Drops files on the page, as a drag from the desktop would. */
async function dropFiles(page: Page, files: { name: string; bytes: number[] }[]) {
  await page.evaluate((files) => {
    const transfer = new DataTransfer();
    for (const { name, bytes } of files)
      transfer.items.add(new File([new Uint8Array(bytes)], name));
    for (const type of ["dragenter", "dragover", "drop"])
      document.body.dispatchEvent(
        new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true })
      );
  }, files);
}

const note = (page: Page, key: string) => page.locator(`#f-${key}-note`);

test("Magnet reads a link into fields and builds one canonical link from them", async ({
  page,
}) => {
  await page.goto("/Tools/magnet/");
  await expect(page.locator('[data-view="link"]')).toHaveAttribute("aria-pressed", "true");
  await page
    .locator("#input")
    .fill(
      `magnet:?dn=Ubuntu+24.04&XT=urn%3Abtih%3A${V1_32}&tr=udp://t.example:1/a&xl=6114656256&zz=%41#frag`
    );
  await expect(page.locator("#input-note")).toHaveText(
    "Magnet link · 1 tracker · Text after # was dropped; a # in a value is written %23."
  );
  await expect(page.locator("#f-v1")).toHaveValue(V1);
  await expect(page.locator("#f-name")).toHaveValue("Ubuntu 24.04");
  await expect(note(page, "size")).toHaveText("5.7 GB");
  await expect(page.locator("#f-other")).toHaveValue("zz=%41");
  await expect(page.locator("#more")).toHaveAttribute("open", "");
  const link = `magnet:?xt=urn:btih:${V1}&dn=Ubuntu%2024.04&xl=6114656256&tr=udp%3A%2F%2Ft.example%3A1%2Fa&zz=%41`;
  await expect(page.locator("#link")).toHaveValue(link);
  await expect(page.locator("#link-note")).toHaveText(`${link.length} characters`);
  await expect(page.locator("#form-v1-hex")).toHaveText(V1);
  await expect(page.locator("#form-v1-base32")).toHaveText(V1_32);
  await expect(page.locator("#form-v2-hex")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy v1 Base32" })).toBeVisible();

  // Editing a field rebuilds the link and leaves the input as written.
  const input = await page.locator("#input").inputValue();
  await page.locator("#f-name").fill("Renamed+");
  await expect(page.locator("#link")).toHaveValue(link.replace("Ubuntu%2024.04", "Renamed%2B"));
  await expect(page.locator("#input-note")).toHaveText("Fields edited since");
  await expect(page.locator("#input")).toHaveValue(input);

  // A field in error is marked, and the link waits for it.
  await page.locator("#f-trackers").fill("udp://t.example:1/a\nnot a url");
  await expect(note(page, "trackers")).toHaveText("Line 2 is not a URL.");
  await expect(page.locator("#f-trackers")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#link-fix")).toHaveText("Fix the marked fields.");
  await expect(page.locator("#link")).toBeHidden();
  await expect(page.locator("#link-copy")).toBeDisabled();
  await page.locator("#f-trackers").fill("ftp://t.example/");
  await expect(note(page, "trackers")).toHaveText("Few clients know ftp:");
  await expect(page.locator("#f-trackers")).not.toHaveAttribute("aria-invalid", "true");

  // A hash is written back in lowercase hex once it is left.
  await page.locator("#f-v2").fill("1220" + V2.toUpperCase());
  await page.locator("#f-v2").blur();
  await expect(page.locator("#f-v2")).toHaveValue(V2);
  await expect(page.locator("#form-v2-truncated")).toHaveText(V2.slice(0, 40));
  await expect(page.locator("#link")).toHaveValue(/&xt=urn:btmh:1220d8dd/);

  // Base32 for v1, a setting for the whole app, kept across reloads.
  await page.locator("#settings-toggle").click();
  await page.locator("#base32").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#settings")).toBeHidden();
  await expect(page.locator("#link")).toHaveValue(new RegExp(`^magnet:\\?xt=urn:btih:${V1_32}&`));

  // The tab's draft keeps the input and the fields as they were edited.
  await page.reload();
  await expect(page.locator("#input")).toHaveValue(input);
  await expect(page.locator("#f-name")).toHaveValue("Renamed+");
  await expect(page.locator("#base32")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#link")).toHaveValue(new RegExp(`urn:btih:${V1_32}`));

  // Errors in the input itself, and emptying it.
  await page.locator("#input").fill("d41d8cd98f00b204e9800998ecf8427e");
  await expect(page.locator("#input-note")).toContainText("likely an MD5");
  await expect(page.locator("#input-note")).toHaveAttribute("data-error", "true");
  await page.locator("#input").fill("");
  await expect(page.locator("#input-note")).toHaveText("");
  await expect(page.locator("#f-v1")).toHaveValue("");
  await expect(page.locator("#link")).toHaveValue("");
  await expect(note(page, "v1")).toHaveText("");
});

test("Magnet reads a torrent file, fills Select only from its files and forgets it on reload", async ({
  page,
}) => {
  await page.goto("/Tools/magnet/");
  await page.locator("#input").fill(V1);
  await expect(page.locator("#f-v1")).toHaveValue(V1);
  await openTorrent(page, "leaves.torrent");
  await expect(page.locator("#input-note")).toHaveText(
    "Leaves of Grass by Walt Whitman.epub · 353.5 KB"
  );
  await expect(page.locator("#input")).toHaveValue("");
  await expect(page.locator("#f-v1")).toHaveValue(LEAVES);
  await expect(page.locator("#f-size")).toHaveValue("");
  // The link parse-torrent publishes for it: the torrent names no trackers.
  await expect(page.locator("#link")).toHaveValue(
    `magnet:?xt=urn:btih:${LEAVES}&dn=Leaves%20of%20Grass%20by%20Walt%20Whitman.epub`
  );
  const card = page.locator("#torrent-card");
  await expect(card).toBeVisible();
  await expect(page.locator("#torrent-note")).toHaveText("v1");
  await expect(page.locator("#torrent-meta")).toContainText("Pieces23");
  await expect(page.locator("#torrent-meta")).toContainText("Created byuTorrent/3300");
  await expect(page.locator("#torrent-meta")).toContainText("2013-08-01");
  // Plain text: nothing in a torrent becomes a link.
  await expect(card.locator("a")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Files" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Leaves of Grass by Walt Whitman.epub" }).check();
  await expect(page.locator("#f-selectOnly")).toHaveValue("0");
  await expect(page.locator("#link")).toHaveValue(/\.epub&so=0$/);
  await expect(page.locator("#input-note")).toHaveText("Fields edited since");
  await page.locator("#f-selectOnly").fill("");
  await expect(page.getByRole("checkbox", { name: "Leaves of Grass" })).not.toBeChecked();

  await page.reload();
  await expect(page.locator("#torrent-again")).toHaveText(
    "Leaves of Grass by Walt Whitman.epub: open it again to inspect."
  );
  await expect(page.locator("#f-v1")).toHaveValue(LEAVES);

  // A hybrid: both hashes, and padding files behind their own button.
  await openTorrent(page, "v2-hybrid.torrent");
  await expect(page.locator("#torrent-note")).toHaveText("Hybrid: v1 and v2");
  await expect(page.locator("#f-v2")).toHaveValue(
    "518fbaf39b37020c896e8768a967da6d76bbd5ef7a02c761021b65a72c6cfa11"
  );
  const rows = page.locator("#files tbody tr");
  await expect(rows).toHaveCount(9);
  await page.locator("#show-padding").click();
  await expect(rows).toHaveCount(18);
  await expect(page.locator("#show-padding")).toHaveText("Hide 9 padding files");

  // Several files dropped on Link: the first is read, and Batch is pointed to.
  const leaves = [...(await readFile(FIXTURES + "leaves.torrent"))];
  await dropFiles(page, [
    { name: "leaves.torrent", bytes: leaves },
    { name: "two.torrent", bytes: leaves },
    { name: "three.torrent", bytes: leaves },
  ]);
  await expect(page.locator("#input-note")).toHaveText(
    "Leaves of Grass by Walt Whitman.epub · 353.5 KB · 3 files: use Batch for several"
  );
  // Not a torrent: the error names the file and its byte.
  await dropFiles(page, [{ name: "broken.torrent", bytes: [...Buffer.from("d4:infoi01ee")] }]);
  await expect(page.locator("#input-note")).toHaveText("broken.torrent: Bad integer at byte 7.");
});

test("Magnet opens Codes on the link as a QR code's text, keeping Codes' other fields", async ({
  page,
}) => {
  await page.goto("/Tools/codes/");
  await page.locator("#link-url").fill("example.org/kept");
  await expect(page.locator("#encoded")).toHaveText("https://example.org/kept");
  await page.goto("/Tools/magnet/");
  await page.locator("#input").fill(`magnet:?xt=urn:btih:${V1}&dn=x`);
  await expect(page.locator("#link")).toHaveValue(`magnet:?xt=urn:btih:${V1}&dn=x`);
  await page.locator("#to-codes").click();
  await expect(page).toHaveURL(/\/codes\/$/);
  await expect(page.locator("#text-content")).toHaveValue(`magnet:?xt=urn:btih:${V1}&dn=x`);
  await expect(page.locator('[data-type="text"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#status")).not.toHaveAttribute("data-error", "true");
  await expect(page.locator("#encoded")).toHaveText(`magnet:?xt=urn:btih:${V1}&dn=x`);
  await expect(page.locator("#link-url")).toHaveValue("example.org/kept");
});

test("Magnet's Batch converts lines and torrent files, and lists what did not convert", async ({
  page,
}) => {
  await page.goto("/Tools/magnet/");
  await page.locator('[data-view="batch"]').click();
  await expect(page.locator("#view-batch")).toBeVisible();
  await expect(page.locator("#view-link")).toBeHidden();
  await page.locator("#batch-input").fill(`${V1}\n\nnope\nmagnet:?xt=urn:btmh:1220${V2}&dn=x`);
  await expect(page.locator("#batch-count")).toHaveText("2 converted, 1 error");
  await expect(page.locator("#batch-output")).toHaveValue(
    `magnet:?xt=urn:btih:${V1}\nmagnet:?xt=urn:btmh:1220${V2}&dn=x`
  );
  await expect(page.locator("#batch-errors")).toHaveText(
    "Line 3: An infohash is 40 hex or 32 Base32 characters (v1), or 64 hex (v2). This has 4."
  );
  await openTorrent(page, "leaves.torrent", "#batch-open");
  await expect(page.locator("#batch-files")).toHaveText("1 torrent file read");
  await expect(page.locator("#batch-count")).toHaveText("3 converted, 1 error");
  await page.locator('[data-output="v1-hex"]').click();
  await expect(page.locator("#batch-output")).toHaveValue(`${V1}\n${LEAVES}`);
  await expect(page.locator("#batch-errors li")).toHaveText([
    /^Line 3: /,
    "Line 4: v2 only; it has no v1 infohash.",
  ]);
  await page.locator('[data-output="minimal"]').click();
  await expect(page.locator("#batch-output")).toHaveValue(
    `magnet:?xt=urn:btih:${V1}\nmagnet:?xt=urn:btmh:1220${V2}\nmagnet:?xt=urn:btih:${LEAVES}`
  );
  // The view, the lines and the output kept; the files must be opened again.
  await page.reload();
  await expect(page.locator("#view-batch")).toBeVisible();
  await expect(page.locator('[data-view="batch"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-output="minimal"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#batch-count")).toHaveText("2 converted, 1 error");
  await page.locator("#batch-clear").click();
  await expect(page.locator("#batch-output")).toHaveValue("");
  await expect(page.locator("#batch-count")).toHaveText("");
});

test("Magnet works without saving over a draft it cannot read", async ({ page }) => {
  // Written from another page: Magnet keeps its own draft as it is left.
  await page.goto("/Tools/");
  const saved = JSON.stringify({ version: 999, value: {} });
  await page.evaluate((value) => sessionStorage.setItem("tools.magnet.draft", value), saved);
  await page.goto("/Tools/magnet/");
  await expect(page.locator("#draft-status")).toContainText("Clear this app's session storage");
  await page.locator("#input").fill(V1);
  await expect(page.locator("#link")).toHaveValue(`magnet:?xt=urn:btih:${V1}`);
  expect(await page.evaluate(() => sessionStorage.getItem("tools.magnet.draft"))).toBe(saved);
});

test("a torrent opened right after typing a link replaces it, however long it takes to read", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return read.call(this);
    };
  });
  await page.goto("/Tools/magnet/");
  const bytes = [...(await readFile(FIXTURES + "leaves.torrent"))];
  // In one step, so the drop comes before the typed link is read.
  await page.evaluate((bytes) => {
    const input = document.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = "magnet:?dn=typed";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], "leaves.torrent"));
    document.body.dispatchEvent(
      new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true })
    );
  }, bytes);
  await expect(page.locator("#torrent-card")).toBeVisible();
  await expect(page.locator("#f-v1")).toHaveValue(LEAVES);
  await expect(page.locator("#input")).toHaveValue("");
});

test("Magnet's header steps and phone layout fit in one row, with nothing folded", async ({
  page,
}) => {
  const app = findApp("magnet")!;
  await page.goto("/Tools/magnet/");
  await page.locator("#input").fill(`magnet:?xt=urn:btih:${V1}&xt=urn:btmh:1220${V2}`);
  await openTorrent(page, "v2-hybrid.torrent");
  // Read and drawn before the layout below is measured.
  await expect(page.locator("#torrent-card")).toBeVisible();
  const fits = () =>
    page.evaluate(() => {
      const header = document.querySelector("header")!;
      return (
        header.scrollWidth <= header.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth
      );
    });
  await page.setViewportSize({ width: app.compactHome! + 1, height: 900 });
  await expect(page.locator(".ui-home-label")).not.toHaveCSS("position", "absolute");
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: app.compactHome!, height: 900 });
  await expect(page.locator(".ui-home-label")).toHaveCSS("position", "absolute");
  await expect(page.locator(".ui-app-name")).not.toHaveCSS("position", "absolute");
  await page.setViewportSize({ width: (app.compactHeader as number) + 1, height: 900 });
  await expect(page.locator(".ui-app-name")).not.toHaveCSS("position", "absolute");
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: app.compactHeader as number, height: 900 });
  await expect(page.locator(".ui-app-name")).toHaveCSS("position", "absolute");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(fits, `${width}px`).toBe(true);
    for (const id of ["settings-toggle", "theme-toggle", "help-toggle"])
      await expect(page.locator("#" + id)).toBeInViewport();
    await expect(page.locator('[data-view="batch"]')).toBeInViewport();
    expect(await page.locator("header").evaluate((el) => el.getBoundingClientRect().height)).toBe(
      48
    );
  }
  await expect(page.locator("header .ui-menu-more, header [aria-label='More']")).toHaveCount(0);
  // One column: Input, then Link, then Torrent, then Fields.
  const top = async (selector: string) => (await page.locator(selector).boundingBox())!.y;
  expect(await top(".magnet-input-card")).toBeLessThan(await top(".magnet-link-card"));
  expect(await top(".magnet-link-card")).toBeLessThan(await top("#torrent-card"));
  expect(await top("#torrent-card")).toBeLessThan(await top(".magnet-fields-card"));
  // The same column on a wide screen, centred.
  await page.setViewportSize({ width: 1400, height: 900 });
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  for (const selector of [".magnet-link-card", "#torrent-card", ".magnet-fields-card"])
    expect((await box(selector)).x).toBe((await box(".magnet-input-card")).x);
  expect(Math.round((await box(".magnet-input-card")).width)).toBe(880);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.locator('[data-view="batch"]').click();
  await expect.poll(fits).toBe(true);
});

test("Magnet has no automated WCAG A/AA violations in either theme", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  await page.locator("#input").fill("magnet:?xt=urn:btih:" + V1 + "&so=x");
  await openTorrent(page, "v2-hybrid.torrent");
  // Read, so it does not fill the field again after it is typed in.
  await expect(page.locator("#torrent-card")).toBeVisible();
  await page.locator("#f-selectOnly").fill("9-1");
  await expect(note(page, "selectOnly")).toHaveAttribute("data-error", "true");
  for (const view of ["link", "batch"]) {
    await page.locator(`[data-view="${view}"]`).click();
    if (view === "batch") await page.locator("#batch-input").fill(`${V1}\nnope`);
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) })),
        `${view} in ${theme}`
      ).toEqual([]);
    }
  }
});

test("Magnet puts a torrent away once something else is typed", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  await openTorrent(page, "v2-hybrid.torrent");
  await expect(page.locator("#torrent-card")).toBeVisible();
  await page.locator("#input").fill(V1);
  await expect(page.locator("#f-v1")).toHaveValue(V1);
  await expect(page.locator("#torrent-card")).toBeHidden();
  await openTorrent(page, "leaves.torrent");
  await expect(page.locator("#torrent-card")).toBeVisible();
  await page.locator("#input-clear").click();
  await expect(page.locator("#torrent-card")).toBeHidden();
  await expect(page.locator("#link")).toHaveValue("");
});

test("Magnet drops a torrent still being read once typing starts", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  // The torrent's bytes arrive only when released, so typing can start while it is read.
  await page.evaluate(() => {
    const original = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = function (this: Blob) {
      return new Promise((resolve) => {
        (window as unknown as { release: () => void }).release = () => resolve(original.call(this));
      });
    };
  });
  await dropFiles(page, [
    { name: "leaves.torrent", bytes: [...(await readFile(FIXTURES + "leaves.torrent"))] },
  ]);
  await expect(page.locator("#input-note")).toHaveText("Reading…");
  // Typing starts, and the read finishes before typing pauses.
  await page.evaluate((hash) => {
    const input = document.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = hash;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    (window as unknown as { release: () => void }).release();
  }, V1);
  await expect(page.locator("#f-v1")).toHaveValue(V1);
  await expect(page.locator("#input")).toHaveValue(V1);
  await expect(page.locator("#input-note")).toHaveText("v1 infohash (hex)");
  await expect(page.locator("#torrent-card")).toBeHidden();
});

test("Magnet's file filter applies only while it is shown", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  // 400 files and 200 padding files: the filter appears only with the padding shown.
  const files = [
    ...Array.from({ length: 400 }, (_, i) => ({
      length: 1,
      path: [`file${String(i).padStart(3, "0")}`],
    })),
    ...Array.from({ length: 200 }, (_, i) => ({ attr: "p", length: 1, path: [".pad", String(i)] })),
  ];
  const info = { files, name: "many", "piece length": 16384, pieces: new Uint8Array(20) };
  await dropFiles(page, [{ name: "many.torrent", bytes: [...bencode({ info })] }]);
  const rows = page.locator("#files tbody tr");
  const filter = page.locator("#file-filter");
  await expect(rows).toHaveCount(400);
  await expect(filter).toBeHidden();
  await page.locator("#show-padding").click();
  await expect(page.locator("#files-note")).toHaveText("500 of 600 shown");
  await filter.fill("file00");
  await expect(rows).toHaveCount(10);
  await page.locator("#show-padding").click();
  await expect(filter).toBeHidden();
  await expect(rows).toHaveCount(400);
  await expect(page.locator("#files-note")).toHaveText("400 files");
});

test("Magnet's Batch queues files dropped while others are read, up to 500", async ({ page }) => {
  await page.goto("/Tools/magnet/");
  await page.locator('[data-view="batch"]').click();
  const leaves = [...(await readFile(FIXTURES + "leaves.torrent"))];
  const copies = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({ name: `t${from + i}.torrent`, bytes: leaves }));
  // A second drop before the first is read joins the queue rather than replacing it.
  await dropFiles(page, copies(3));
  await dropFiles(page, copies(2, 3));
  await expect(page.locator("#batch-files")).toHaveText("5 torrent files read");
  await expect(page.locator("#batch-count")).toHaveText("5 converted, 0 errors");
  await dropFiles(page, copies(497, 5));
  await expect(page.locator("#batch-files")).toHaveText("500 torrent files read");
  await expect(page.locator("#batch-count")).toHaveText(
    "500 converted, 0 errors. 2 files over the limit were not read."
  );
  await page.locator("#batch-clear").click();
  await expect(page.locator("#batch-files")).toHaveText("");
  await expect(page.locator("#batch-count")).toHaveText("");
});
