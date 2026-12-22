import { expect, test } from "bun:test";
import { formatCount, plural } from "./words.js";

test("counts are grouped in English, with the word in the number they need", () => {
  expect(formatCount(1234567)).toBe("1,234,567");
  expect(plural(0, "file")).toBe("0 files");
  expect(plural(1, "file")).toBe("1 file");
  expect(plural(1234, "file")).toBe("1,234 files");
  expect(plural(1, "entry", "entries")).toBe("1 entry");
  expect(plural(2, "entry", "entries")).toBe("2 entries");
});
