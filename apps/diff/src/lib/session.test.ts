import { beforeEach, describe, expect, test } from "bun:test";
import { parseSession, readSession, writeSession } from "./session.js";

beforeEach(() => sessionStorage.clear());

describe("parseSession", () => {
  test("every field read with a default, so another app can write only the texts", () => {
    expect(parseSession({ before: "a", after: "b" })).toEqual({
      before: "a",
      after: "b",
      beforeName: null,
      afterName: null,
      mode: "text",
    });
    expect(
      parseSession({ before: 1, after: null, beforeName: "x.json", afterName: 3, mode: "json" })
    ).toEqual({ before: "", after: "", beforeName: "x.json", afterName: null, mode: "json" });
    expect(parseSession({ mode: "yaml", beforeName: "" }).mode).toBe("text");
    expect(parseSession({ beforeName: "" }).beforeName).toBeNull();
  });
});

describe("the draft", () => {
  test("written and read back", () => {
    const session = {
      before: "a\r\n",
      after: "b",
      beforeName: "a.txt",
      afterName: null,
      mode: "json" as const,
    };
    expect(writeSession(session)).toBe(true);
    expect(readSession()).toEqual({ session });
  });

  test("none yet", () => {
    expect(readSession()).toEqual({ session: null });
  });

  test("a draft of another version is refused with a message", () => {
    sessionStorage.setItem(
      "tools.diff.draft",
      JSON.stringify({ version: 2, value: { before: "x" } })
    );
    const read = readSession();
    expect(read.session).toBeNull();
    expect(read.error).toContain("Clear this app's session storage");
  });

  test("over 2 MB it is dropped, and the next read says so", () => {
    const big = "x".repeat(2 * 1024 * 1024);
    const ok = writeSession({
      before: big,
      after: "",
      beforeName: null,
      afterName: null,
      mode: "text",
    });
    expect(ok).toBe(false);
    expect(readSession()).toEqual({ session: null, dropped: true });
  });
});
