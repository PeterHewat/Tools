import { beforeEach, describe, expect, test } from "bun:test";
import { readDraft } from "@tools/ui";
import { stored } from "./test-idb.js";
import { DRAFT_VERSION, readNotesDraft } from "./lib/draft.js";
import { decodePrefs } from "./lib/prefs.js";
import { encodeRecord } from "./lib/records.js";
import type { NoteRecord } from "./lib/types.js";
import type { BarKind } from "./lib/sync.js";
import type { BarAction, Bars } from "./list.js";
import type { NotePane, SaveState } from "./note-pane.js";
import { type AppState, createSession } from "./session.js";
import { clearNotes, loadNotes } from "./store.js";

const note = (id: string, rev = 1): NoteRecord => ({
  id,
  title: id.toUpperCase(),
  text: `${id} text`,
  created: 1,
  updated: 2,
  rev,
  pinned: false,
});

/** The session with a pane and bars that only remember what they were told. */
async function setUp(notes: NoteRecord[], lastNote: string | null) {
  for (const n of notes) stored().set(n.id, encodeRecord(n));
  const loaded = await loadNotes();
  if (!loaded.ok) throw new Error("unreadable");
  const state: AppState = {
    storage: true,
    notes: loaded.notes,
    prefs: { ...decodePrefs(null), lastNote },
    view: "split",
    query: "",
    words: [],
  };
  const bars = new Map<BarKind, { message: string; actions: readonly BarAction[] }>();
  const barsApi: Bars = {
    set: (kind, message, actions = []) => void bars.set(kind, { message, actions }),
    clear: (kind) => void bars.delete(kind),
    has: (kind) => bars.has(kind),
    focus: () => {},
  };
  const saves: SaveState[] = [];
  const title = { value: "", focus() {} } as unknown as HTMLTextAreaElement;
  const editor = {
    text: "",
    setText(text: string) {
      this.text = text;
    },
  };
  const preview = { renderedText: "" };
  const pane = {
    title,
    editor,
    preview,
    open(t: string, text: string) {
      title.value = t;
      editor.text = text;
    },
    sync(t: string, text: string) {
      title.value = t;
      editor.text = text;
    },
    say() {},
    setOpen() {},
    setSave: (s: SaveState) => void saves.push(s),
    setDraftKept() {},
    renderNow() {
      preview.renderedText = editor.text;
    },
    markWords() {},
  } as unknown as NotePane;
  const session = createSession({
    state,
    pane,
    bars: barsApi,
    setPrefs: (change) => void (state.prefs = { ...state.prefs, ...change }),
    setView: () => {},
    renderList: () => {},
    onShow: () => {},
    onEmpty: () => {},
    shown: () => [...state.notes].sort((a, b) => a.id.localeCompare(b.id)),
  });
  session.start(null);
  return { session, state, bars, saves, pane };
}

beforeEach(async () => {
  sessionStorage.clear();
  await clearNotes();
});

describe("Delete", () => {
  test("deletes the open note and opens the next, with Undo", async () => {
    const { session, bars, state } = await setUp([note("a"), note("b")], "a");
    expect(session.openId).toBe("a");
    await session.deleteOpen();
    expect(session.openId).toBe("b");
    expect([...stored().keys()]).toEqual(["b"]);
    expect(state.notes.map((n) => n.id)).toEqual(["b"]);
    expect(bars.get("info")?.message).toBe("Deleted “A”");
  });

  test("deleted in another tab while Delete waits: no bar is left stuck", async () => {
    const { session, bars } = await setUp([note("a"), note("b")], "a");
    // Another tab deletes it; this tab's reload is queued after Delete looked but before it ran.
    stored().delete("a");
    const deleting = session.deleteOpen();
    const syncing = session.sync();
    await Promise.all([deleting, syncing]);
    // Nothing more is deleted here: the bar says why, and its buttons still act.
    expect(session.openId).toBe("a");
    expect(bars.get("deleted")?.message).toBe("Deleted in another tab");
    expect(bars.has("info")).toBe(false);
    bars
      .get("deleted")
      ?.actions.find((a) => a.label === "Close")
      ?.run();
    await Bun.sleep(5);
    expect(session.openId).toBeNull();
    expect(bars.has("deleted")).toBe(false);
  });

  test("a note this version cannot read is not deleted, and the status line says so", async () => {
    const { session, saves } = await setUp([note("a"), note("b")], "a");
    const newer = { v: 3, note: { ...note("a", 2), extra: 1 } };
    stored().set("a", newer);
    await session.deleteOpen();
    expect(session.openId).toBe("a");
    expect(stored().get("a")).toEqual(newer);
    expect(saves.at(-1)).toEqual({ kind: "failed", reason: "Storage is not available" });
  });
});

describe("another tab's change", () => {
  test("the conflict bar's wording follows what the last reload found", async () => {
    const { session, bars, pane } = await setUp([note("a")], "a");
    pane.editor.setText("mine", "edit");
    session.changed();
    // Another tab saves first.
    stored().set("a", encodeRecord({ ...note("a", 2), text: "theirs" }));
    expect(await session.saveNow()).toBe(false);
    expect(bars.get("conflict")?.message).toBe("Changed in another tab");
    const press = async (label: string) => {
      bars
        .get("conflict")
        ?.actions.find((a) => a.label === label)
        ?.run();
      await session.saveNow();
    };
    // Use theirs, while another note in the store cannot be read.
    stored().set("z", { v: 3, note: {} });
    await press("Use theirs");
    expect(bars.get("conflict")?.message).toBe(
      "Changed in another tab. The stored notes could not be read; try again."
    );
    expect(pane.editor.text).toBe("mine");
    stored().delete("z");
    await press("Use theirs");
    expect(bars.has("conflict")).toBe(false);
    expect(pane.editor.text).toBe("theirs");
  });
});

describe("the tab's draft", () => {
  test("keeps whether the open note is new here, and when it was made", async () => {
    const { session } = await setUp([note("a")], "a");
    await session.newNote();
    session.keepDraft();
    const kept = readNotesDraft(readDraft("notes", DRAFT_VERSION).value);
    expect(kept?.id).toBe(session.openId);
    expect(kept?.fresh).toBe(true);
    expect(typeof kept?.created).toBe("number");
    await session.openNote("a");
    expect(readNotesDraft(readDraft("notes", DRAFT_VERSION).value)).toMatchObject({
      id: "a",
      fresh: false,
      created: 1,
    });
  });
});

describe("ticking a task", () => {
  test("ticks the task at the offset rendered", async () => {
    const { session, pane } = await setUp([note("a")], "a");
    pane.editor.setText("- [ ] milk\n- [ ] eggs", "edit");
    pane.renderNow();
    session.tick(2, true);
    expect(pane.editor.text).toBe("- [x] milk\n- [ ] eggs");
  });

  test("a preview behind the text is rendered again and the tick ignored", async () => {
    const { session, pane } = await setUp([note("a")], "a");
    pane.editor.setText("- [ ] milk\n- [ ] eggs", "edit");
    pane.renderNow();
    // A task typed above, not yet in the preview: milk's offset is now bread's marker.
    pane.editor.setText("- [ ] bread\n- [ ] milk\n- [ ] eggs", "edit");
    session.tick(2, true);
    expect(pane.editor.text).toBe("- [ ] bread\n- [ ] milk\n- [ ] eggs");
    expect(pane.preview.renderedText).toBe(pane.editor.text);
  });
});
