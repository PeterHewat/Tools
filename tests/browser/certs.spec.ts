import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** The committed fixtures (see apps/certs/src/lib/x509.test.ts for how they were made). */
const fixture = (name: string): string =>
  readFileSync(`apps/certs/src/lib/fixtures/${name}.pem`, "utf8");
const der = (pem: string, index = 0): Buffer =>
  Buffer.from(
    [...pem.matchAll(/-----BEGIN [^-]+-----([^-]+)-----END/g)][index]![1]!.replace(/\s/g, ""),
    "base64"
  );
const CHAIN = fixture("example-chain");

const input = (page: Page) =>
  page.getByRole("textbox", { name: "Certificates and requests", exact: true });
const rows = (page: Page) => page.locator(".certs-row");
/** The check of that name exactly ("Signature", not "Signature algorithm"). */
const check = (page: Page, name: string) =>
  page
    .locator(".certs-check")
    .filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) });

async function paste(page: Page, text: string): Promise<void> {
  await input(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test("Certs opens empty, then shows the example chain with one failing check", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/Tools/certs/");
  await expect(page.locator("#input .cm-placeholder")).toBeVisible();
  await expect(page.locator("#checks-card")).toBeHidden();
  await page.locator("#example").click();
  await expect(page.locator("#input-note")).toHaveText("3 certificates");
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText("example.test");
  await expect(rows(page).nth(0)).toContainText("signed by #2");
  await expect(rows(page).nth(2)).toContainText("self-signed");
  await expect(rows(page).nth(0)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#hostname")).toHaveValue("www.example.test");
  // Each block is named in the editor.
  await expect(page.locator("#input .cm-note").first()).toHaveText("#1 example.test");

  await expect(check(page, "Parsed")).toContainText("X.509 v3 certificate");
  await expect(check(page, "Hostname")).toHaveAttribute("data-state", "fail");
  await expect(check(page, "Hostname").locator(".certs-state")).toHaveText("Fail");
  await expect(check(page, "Signature")).toContainText("Signed by #2 (Example Intermediate CA)");
  await expect(check(page, "Issuer may sign certificates")).toHaveAttribute("data-state", "pass");
  await expect(check(page, "Trust")).toContainText("Not checked");
  await expect(check(page, "Revocation").locator("code")).toHaveText([
    "http://ocsp.example.test",
    "http://crl.example.test/inter.crl",
  ]);

  await page.locator("#hostname").fill("https://example.test:443/path");
  await expect(check(page, "Hostname")).toHaveAttribute("data-state", "pass");

  // Details of the leaf: the fingerprint as openssl gives it, every section open.
  const sha256 = createHash("sha256").update(der(CHAIN)).digest("hex").toUpperCase();
  await expect(page.locator("#details")).toContainText(sha256.match(/../g)!.join(":"));
  await expect(page.locator("#details details")).toHaveCount(7);
  await expect(page.locator("#details details[open]")).toHaveCount(7);
  await expect(page.locator("#details")).toContainText("CN=example.test,O=Tools Example");

  // The root: self-signed, no issuer checks, no hostname for a CA.
  await rows(page).nth(2).click();
  await expect(page.locator("#details-title")).toHaveText("Details of #3");
  await expect(check(page, "Signature")).toContainText(
    "Self-signed: signature verified with its own key"
  );
  await expect(check(page, "Issuer may sign certificates")).toHaveCount(0);
  await expect(check(page, "Hostname")).toContainText("A CA certificate is not a server's");

  // The expected fingerprint is compared with every certificate, whichever is selected.
  await page.locator("#expected").fill(sha256.toLowerCase());
  await expect(check(page, "Expected fingerprint")).toContainText(
    "Matches the SHA-256 fingerprint of #1"
  );
  expect(errors).toEqual([]);
});

test("Certs reorders a chain, reads requests and skipped blocks, and underlines a broken one", async ({
  page,
}) => {
  await page.goto("/Tools/certs/");
  const blocks = CHAIN.trim().split(/\n(?=-----BEGIN)/);
  const broken = "-----BEGIN CERTIFICATE-----\nMIIBCgAA\n-----END CERTIFICATE-----";
  await paste(
    page,
    [
      blocks[2],
      blocks[1],
      blocks[0],
      "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----",
      fixture("request"),
      broken,
    ].join("\n")
  );
  await expect(page.locator("#input-note")).toHaveText(/^#6: length at byte 1 runs past the end/);
  await expect(page.locator("#input .cm-error-mark")).toHaveCount(1);
  await expect(
    page.locator("#input .cm-note", { hasText: "#4 skipped: PUBLIC KEY" })
  ).toBeVisible();
  await expect(page.locator(".certs-order")).toContainText("Order found: #3, #2, #1");
  await expect(page.locator(".certs-group", { hasText: "Requests" })).toContainText(
    "request.example.test"
  );
  await page.locator(".certs-row", { hasText: "request.example.test" }).click();
  await expect(check(page, "Signature")).toContainText("The requester holds the private key");
  await expect(page.locator("#details")).toContainText("present, not shown");
  await expect(page.locator("#details")).not.toContainText("not-a-secret");
  await page.locator(".certs-group", { hasText: "Not read" }).locator(".certs-row").click();
  await expect(page.locator("#checks .certs-check")).toHaveCount(1);
  await expect(check(page, "Parsed")).toHaveAttribute("data-state", "fail");
});

test("Certs keeps the keyboard on the chain row it selects", async ({ page }) => {
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  await expect(rows(page)).toHaveCount(3);
  await rows(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#details-title")).toHaveText("Details of #2");
  await expect(rows(page).nth(1)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(rows(page).nth(2)).toBeFocused();
});

test("Certs never draws new blocks against the chain of the old ones", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Verifying waits while the page says so, holding the read of the input open.
  await page.addInitScript(() => {
    const verify = SubtleCrypto.prototype.verify;
    SubtleCrypto.prototype.verify = async function (this: SubtleCrypto, ...args) {
      while ((window as { holdVerify?: boolean }).holdVerify)
        await new Promise((resolve) => setTimeout(resolve, 20));
      return verify.apply(this, args);
    } as typeof verify;
  });
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  await expect(rows(page)).toHaveCount(3);
  await page.evaluate(() => ((window as { holdVerify?: boolean }).holdVerify = true));
  // The leaf deleted: two blocks, numbered #1 and #2, while the chain still links three.
  const blocks = CHAIN.trim().split(/\n(?=-----BEGIN)/);
  await paste(page, [blocks[1], blocks[2]].join("\n"));
  await expect(page.locator("#input-note")).toHaveText("2 certificates");
  await rows(page).nth(0).click();
  await expect(rows(page)).toHaveCount(3);
  await page.evaluate(() => ((window as { holdVerify?: boolean }).holdVerify = false));
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText("signed by #2");
  expect(errors).toEqual([]);
});

test("Certs never keeps a private key, and Remove private key deletes it", async ({ page }) => {
  await page.goto("/Tools/certs/");
  await paste(page, fixture("v1"));
  await expect(rows(page)).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("tools.certs.draft")))
    .toContain("BEGIN CERTIFICATE");
  const kept = await page.evaluate(() => sessionStorage.getItem("tools.certs.draft"));
  await input(page).press("ControlOrMeta+End");
  await page.keyboard.insertText(
    "\n-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIA==\n-----END PRIVATE KEY-----\n"
  );
  await expect(page.locator("#private-key")).toBeVisible();
  await expect(page.locator("#input .cm-note", { hasText: "private key: not kept" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => sessionStorage.getItem("tools.certs.draft"))).toBe(kept);
  await page.locator("#remove-key").click();
  await expect(page.locator("#private-key")).toBeHidden();
  await expect(input(page)).not.toContainText("PRIVATE KEY");
  await expect(rows(page)).toHaveCount(1);
});

test("Certs keeps the tab's draft, and an incompatible draft fails closed", async ({ page }) => {
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  await rows(page).nth(1).click();
  await page.locator("#at-date").fill("2030-01-01");
  await page.locator("#at-time").fill("12:00");
  await page.waitForTimeout(500);
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator("#details-title")).toHaveText("Details of #2");
  await expect(page.locator("#hostname")).toHaveValue("www.example.test");
  await expect(page.locator("#at-date")).toHaveValue("2030-01-01");
  await expect(check(page, "Validity period")).toContainText("Valid until 2049-12-31 23:59:59 UTC");
  // A Check at past the end: expired, in the pill and the check.
  await page.locator("#at-date").fill("2050-06-01");
  await expect(check(page, "Validity period")).toContainText("Expired 2049-12-31");
  await expect(rows(page).nth(0).locator(".certs-pill")).toHaveText("Expired");
  // Let that edit be saved: one still waiting is saved on leaving, over what is written below.
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("tools.certs.draft")))
    .toContain("2050-06-01");

  const saved = JSON.stringify({ version: 999, value: { input: "old" } });
  await page.evaluate((value) => sessionStorage.setItem("tools.certs.draft", value), saved);
  await page.reload();
  await expect(page.locator("#draft-status")).toContainText("Clear this app's session storage");
  await page.locator("#example").click();
  await expect(rows(page)).toHaveCount(3);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => sessionStorage.getItem("tools.certs.draft"))).toBe(saved);
});

test.describe("in a zone other than UTC", () => {
  // The runner's own zone may be UTC, where local time reads the same as UTC.
  test.use({ timezoneId: "Europe/Paris" });

  test("Certs settings change the zone and the fingerprint format", async ({ page }) => {
    await page.goto("/Tools/certs/");
    await page.locator("#example").click();
    await page.locator("#settings-toggle").click();
    await page.locator('[data-fingerprints="base64"]').click();
    const sha256 = createHash("sha256").update(der(CHAIN)).digest("base64");
    await expect(page.locator("#details")).toContainText(sha256);
    await page.locator('[data-zone="local"]').click();
    await expect(page.locator("#details")).not.toContainText("23:59:59 UTC");
    await page.keyboard.press("Escape");
    await page.reload();
    await page.locator("#settings-toggle").click();
    await expect(page.locator('[data-zone="local"]')).toHaveAttribute("aria-pressed", "true");
  });
});

test("Certs opens a DER file as PEM and refuses PKCS #12", async ({ page }) => {
  await page.goto("/Tools/certs/");
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#open").click();
  await (
    await chooser
  ).setFiles([
    { name: "leaf.cer", mimeType: "application/pkix-cert", buffer: der(CHAIN) },
    { name: "store.p12", mimeType: "application/x-pkcs12", buffer: Buffer.from([0x30, 0x00]) },
  ]);
  await expect(input(page)).toContainText("# leaf.cer");
  await expect(input(page)).toContainText("-----BEGIN CERTIFICATE-----");
  await expect(page.locator("#input-note")).toContainText(
    "store.p12: PKCS #12 is password-protected"
  );
  await expect(rows(page)).toHaveCount(1);
  // The problem stays said: no later read of the same input replaces it with the count.
  await page.waitForTimeout(500);
  await expect(page.locator("#input-note")).toContainText(
    "store.p12: PKCS #12 is password-protected"
  );
});

test("Certs opens a PKCS #7 bundle into its certificates, and names what it ignores", async ({
  page,
}) => {
  await page.goto("/Tools/certs/");
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#open").click();
  await (
    await chooser
  ).setFiles([
    {
      name: "chain.p7b",
      mimeType: "application/x-pkcs7-certificates",
      buffer: readFileSync("apps/certs/src/lib/fixtures/pkcs7-bundle.p7b"),
    },
  ]);
  await expect(input(page)).toContainText("# chain.p7b");
  await expect(input(page)).toContainText("-----BEGIN PKCS7-----");
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator(".cm-note")).toHaveText(["#1–#3 PKCS7: 3 certificates"]);
  // The same three as the chain, and checked as one: the leaf is signed by #2.
  await expect(check(page, "Signature")).toContainText("Signed by #2 (Example Intermediate CA)");
  await paste(page, fixture("cms-signed"));
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator(".cm-note")).toHaveText([
    "#1 CMS: 1 certificate (signed content, 1 signer info ignored)",
  ]);
});

test("JWT opens Certs on the header's x5c chain", async ({ page }) => {
  await page.goto("/Tools/jwt/");
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const x5c = [0, 1, 2].map((i) => der(CHAIN, i).toString("base64"));
  const token = part({ alg: "RS256", x5c }) + "." + part({ sub: "x" }) + ".c2ln";
  await expect(page.locator("#to-certs")).toBeHidden();
  await page.getByRole("textbox", { name: "JSON Web Token", exact: true }).fill(token);
  await page.locator("#to-certs").click();
  await expect(page).toHaveURL(/\/certs\/$/);
  await expect(rows(page)).toHaveCount(3);
  await expect(input(page)).toContainText("-----BEGIN CERTIFICATE-----");
  await expect(page.locator("#hostname")).toHaveValue("");
});

test("Certs opens Time on the certificate's validity, and Codec on its DER", async ({ page }) => {
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  await page.locator("#to-time").click();
  await expect(page).toHaveURL(/\/time\/$/);
  await expect(page.locator("#batch tbody tr")).toHaveCount(2);
  await expect(page.locator("#batch tbody tr").nth(0)).toContainText("notBefore");
  await expect(page.locator("#batch tbody tr").nth(0)).toContainText("2025-01-01T00:00:00Z");
  await expect(page.locator("#batch tbody tr").nth(1)).toContainText("notAfter");
  await expect(page.locator("#batch tbody tr").nth(1)).toContainText("2049-12-31T23:59:59Z");
  await page.goBack();
  await expect(rows(page)).toHaveCount(3);
  await page.locator("#to-codec").click();
  await expect(page).toHaveURL(/\/codec\/$/);
  await expect(page.locator("#base64 .cm-content")).toHaveText(der(CHAIN).toString("base64"));
});

test("a PEM line of 64 characters never wraps while the input has room for one", async ({
  page,
}) => {
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  // Two columns only while the input still holds a whole line; one column takes over below.
  for (const width of [1400, 1000, 999, 700]) {
    await page.setViewportSize({ width, height: 900 });
    const wrapped = await page.evaluate(
      () =>
        [...document.querySelectorAll("#input .cm-line")]
          .filter((line) => line.textContent!.length === 64)
          .filter((line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
          }).length
    );
    expect(wrapped, `${width}px`).toBe(0);
  }
  const columns = async () =>
    (await page.locator(".certs-results").boundingBox())!.x >
    (await page.locator(".certs-input").boundingBox())!.x;
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(columns).toBe(true);
  await page.setViewportSize({ width: 999, height: 900 });
  await expect.poll(columns).toBe(false);
});

test("Certs fits phones and has no automated WCAG A/AA violations in either theme", async ({
  page,
}) => {
  await page.goto("/Tools/certs/");
  await page.locator("#example").click();
  await expect(rows(page)).toHaveCount(3);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((n) => n.target) })),
      theme
    ).toEqual([]);
  }
  for (const width of [1280, 999, 480, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await expect(page.locator("#settings-toggle")).toBeVisible();
    await expect(page.locator("#theme-toggle")).toBeVisible();
    await expect(page.locator("#help-toggle")).toBeVisible();
  }
  // On a phone the input comes first, at most 12 lines tall.
  const editor = await page.locator("#input .cm-scroller").boundingBox();
  const chain = await page.locator("#chain").boundingBox();
  expect(editor!.y).toBeLessThan(chain!.y);
  const lineHeight = await page
    .locator("#input .cm-line")
    .first()
    .evaluate((line) => line.getBoundingClientRect().height);
  expect(editor!.height).toBeLessThanOrEqual(lineHeight * 12 + 16);
  await page.screenshot({ path: "test-results/certs-phone-example.png", fullPage: true });
});
