import { describe, expect, test } from "bun:test";
import { showStoreFailure, storedDump } from "./store-failure.js";

describe("storedDump", () => {
  test("keeps records as they are, named from the local date", () => {
    const records = [{ v: 9, odd: true }];
    const out = storedDump(records, "tasks", new Date(2026, 10, 2));
    expect(out.filename).toBe("tasks-stored-2026-11-02.json");
    expect(out.text).toBe(`${JSON.stringify(records, null, 2)}\n`);
  });
});

describe("showStoreFailure", () => {
  test("renders the title, problems and the two actions, and stops the app", () => {
    const container = document.createElement("div");
    let stopped = 0;
    showStoreFailure(container, {
      title: "Your tasks cannot be read",
      intro: "Intro.",
      problems: ["one", "two"],
      records: [{ v: 1 }],
      dumpName: "tasks",
      clearMessage: "Delete?",
      clear: async () => {},
      onStop: () => stopped++,
    });
    expect(stopped).toBe(1);
    const box = container.querySelector(".ui-failure");
    expect(box?.querySelector("h2")?.textContent).toBe("Your tasks cannot be read");
    expect([...container.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["one", "two"]);
    const download = container.querySelector(".ui-btn.ui-btn--primary");
    const clear = container.querySelector(".ui-btn.ui-btn--danger");
    expect(download?.textContent).toBe("Download what is stored");
    expect(clear?.textContent).toBe("Clear storage");
  });
});
