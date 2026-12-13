import { expect, test } from "bun:test";
import { FOLD_VIEW, PHONE } from "./header.js";

test("styles.css folds the header at the widths header.ts names", async () => {
  const css = await Bun.file(new URL("../styles.css", import.meta.url)).text();
  const widths = [
    ...css.matchAll(/@media \(width < (\d+)px\) \{\n {2}\.diff-(?:view-btn|modes),/g),
  ].map((m) => Number(m[1]));
  expect(widths).toEqual([FOLD_VIEW, PHONE]);
  expect(PHONE).toBeLessThan(FOLD_VIEW);
});
