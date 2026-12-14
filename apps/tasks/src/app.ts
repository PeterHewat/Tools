/**
 * The running app: the projects as stored, the view, the frozen layout and what is waiting to
 * settle. Every change to a project goes through `commit`, which saves it first and shows it only
 * once it is saved; a save that fails leaves the screen as stored and says so. The task editor
 * (`editor.ts`) and dragging (`drag.ts`) report what the person did; this decides what it does.
 */
import {
  askText,
  byId,
  composing,
  confirmAction,
  downloadText,
  pickFiles,
  showProblems,
} from "@tools/ui";
import { bindDrag } from "./drag.js";
import { dropTarget } from "./drop.js";
import { createEditor, type Editor, type EditorHooks } from "./editor.js";
import { byName } from "./format.js";
import { bindTagFilter } from "./filter.js";
import { bindProjectMenu } from "./header.js";
import { followKeyboard } from "./keyboard.js";
import {
  EMPTY_FROZEN,
  type Frozen,
  type FrozenAll,
  keepRow,
  placeAllRows,
  placeRows,
  reorder,
  type Sections,
  settle,
  settleAll,
  tickEffect,
  tickMessage,
} from "./layout.js";
import {
  type Anchor,
  captureAnchor,
  focusByKey,
  focusKey,
  renderAll,
  renderProject,
  restoreAnchor,
  restoreFocus,
} from "./list.js";
import {
  addLink,
  addTask,
  addTaskAfter,
  addTaskUnlocked,
  addTaskBefore,
  deleteTag,
  deleteTask,
  editTask,
  type MoveResult,
  moveDown,
  moveNextTo,
  moveToTop,
  moveUp,
  newId,
  readyIds,
  removeLink,
  renameTag,
  setTags as setTaskTags,
  tick,
  untick,
  wouldLoop,
} from "./model.js";
import {
  type Prefs,
  prunePrefs,
  readPrefs,
  type Unsaved,
  resolveView,
  unfoldedIn,
  type View,
  withUnfolded,
  writePrefs,
  writeView,
} from "./prefs.js";
import { bindQuickAdd } from "./quick-add.js";
import { adoptTag, cleanTag, keptTags, knownTags, matchesTags, sameTag, TAG_MAX } from "./tags.js";
import { createSettleTimer } from "./settle.js";
import {
  deleteProject,
  loadProjects,
  saveProject,
  type Loaded,
  saveProjects,
  updateProject,
} from "./store.js";
import { exportFile, freeName, parseImport } from "./transfer.js";
import type { Project } from "./types.js";

/** How long after the last tick the view settles, counting only time with nothing held. */
const SETTLE_DELAY = 3000;
/** Two taps in one place within this many ms are one double tap. */
const DOUBLE_TAP = 500;

export interface App {
  /** The projects as stored, in name order. */
  projects(): readonly Project[];
  view(): View;
  /** The open project, or null in All projects. */
  project(): Project | null;
  /**
   * Saves a change to one project and shows it once saved. `change` gets the project as stored
   * when the save's turn comes (saves run one at a time) and returns the new one, or null (or
   * the same project) for no change. `saved` runs right after the save, before the redraw.
   * Resolves with the project before and after, or null when nothing was saved.
   */
  commit(
    projectId: string,
    change: (project: Project) => Project | null,
    saved?: (before: Project, after: Project) => void
  ): Promise<{ before: Project; after: Project } | null>;
  /** Moves every row to its section now. */
  settleNow(): void;
  /** Redraws from the frozen layout, without settling. */
  render(): void;
  /** Opens a project's Ready view or All projects (settles first). */
  setView(view: View): void;
  /** Puts an "after <task>" tag in the quick-add field (Add a chain of steps), or removes it. */
  setTag(taskId: string | null): void;
  /**
   * Opens a task's editor in its row, which stays where it is on the screen: rows ticked just
   * before stay too, until the editor closes. `shown`: the rows as another view had them, which
   * settles first, all but this row.
   */
  openEditor(taskId: string, shown?: Sections): void;
  /** Closes the editor, saving what is typed, and settles. */
  closeEditor(): void;
  /** Shows a save failure (or any problem) in the alert line; null clears it. */
  alert(message: string | null): void;
}

export function startApp(
  initial: Project[],
  prefsIn: Prefs,
  stored: View | null,
  storedTags: readonly string[],
  storedUnsaved: readonly Unsaved[],
  draftOk: boolean
) {
  let projects = [...initial].sort(byName);
  let prefs = prunePrefs(prefsIn, projects);
  if (prefs !== prefsIn) writePrefs(prefs);
  /** Changes this tab's preferences, and the same thing in those stored, which another tab shares. */
  function changePrefs(change: (p: Prefs) => Prefs) {
    prefs = change(prefs);
    writePrefs(change(readPrefs()));
  }
  let view = resolveView(stored, projects, prefs.lastProject);
  /** Tags chosen in the header. A task is shown when it has every one of them. */
  let selected = [...storedTags];
  /** Titles and notes typed that could not be saved, by task ID; the tab's draft has them too. */
  const unsaved = new Map(storedUnsaved.map((u) => [u.taskId, u]));
  let frozen: Frozen = EMPTY_FROZEN;
  let frozenAll: FrozenAll = {};
  /**
   * For each task ticked or unticked since the last settle, by task ID: the done state it had
   * before and the one this tab gave it. Ticking it again restores `before` while it still has
   * `set` (no other tab has changed it since).
   */
  const undo = new Map<string, { before: number | null; set: number | null }>();
  let tagId: string | null = null;
  let status = "";
  let editor: Editor | null = null;
  /** The ready rows the view lists, as last drawn: what moves count. */
  let listed: string[] = [];
  /** A redraw held back while a row is dragged, or while a row's button is pressed. */
  let drawLater = false;
  /** A row's button is held down: the pointer is down on it and not yet released. */
  let pressing = false;
  /** The row the next settle leaves where it is shown (a task being opened). */
  let keeping: { taskId: string; shown: Sections } | null = null;

  const main = byId("app");
  // A redraw replaces the rows. One that lands between a press and its release (the open task
  // saved as focus leaves its title, a change from another tab) would take the button pressed
  // out from under the pointer and lose the click: a tap on a title, a tick box or a chevron
  // would do nothing. So it waits until just after the click, as it waits for a drag.
  main.addEventListener(
    "pointerdown",
    (e) => {
      if (e.isPrimary && e.target instanceof Element && e.target.closest(".tasks-row button"))
        pressing = true;
    },
    true
  );
  const release = () => {
    if (!pressing) return;
    pressing = false;
    // After the click this release brings, which may draw on its own.
    if (drawLater)
      setTimeout(() => {
        if (!drawLater || pressing || drag.active()) return;
        drawLater = false;
        render();
      });
  };
  addEventListener("pointerup", release, true);
  addEventListener("pointercancel", release, true);
  const statusEl = byId("status");
  const alertEl = byId("alert");
  const alertText = byId("alert-text");
  const header = document.querySelector<HTMLElement>("[data-tools-header]");

  const find = (id: string) => projects.find((p) => p.id === id);
  const current = (): Project | null =>
    view.kind === "all" ? null : (find(view.projectId) ?? null);

  function alert(message: string | null) {
    alertText.textContent = message ?? "";
    alertEl.hidden = message === null;
  }
  byId("alert-close").addEventListener("click", () => alert(null));

  const failed = (what: string, error: unknown) =>
    alert(
      `${what} could not be saved, so nothing changed. ${error instanceof Error ? error.message : ""}`.trim()
    );

  /** Keeps the view in the tab's draft, with what is typed and not saved. */
  function keepDraft() {
    if (draftOk) writeView(view, selected, [...unsaved.values()]);
  }

  /** Keeps the view in the tab's draft and the project in the prefs. */
  function remember() {
    keepDraft();
    if (view.kind === "all" || prefs.lastProject === view.projectId) return;
    const lastProject = view.projectId;
    changePrefs((p) => ({ ...p, lastProject }));
  }

  // ---- Drawing ----

  /** The open task was deleted in another tab: its editor goes, and says so. */
  function dropGone() {
    if (!editor) return;
    const { taskId } = editor;
    if (projects.some((p) => p.tasks.some((t) => t.id === taskId))) return;
    const { title } = editor;
    editor = null;
    alert(`“${title}” was deleted in another tab, so it closed here.`);
  }

  function render() {
    if (drag.active() || pressing) {
      drawLater = true;
      return;
    }
    const spot = focusKey();
    const project = current();
    // The tag goes when its task does.
    if (tagId !== null && !project?.tasks.some((t) => t.id === tagId)) tagId = null;
    dropGone();
    const editing = editor && { taskId: editor.taskId, element: editor.element };
    const picked = syncFilter();
    const draw = () => {
      if (project) {
        const unfolded = unfoldedIn(prefs, project.id);
        const placedRows = placeRows(frozen, project);
        const rows = {
          ready: narrow(project, placedRows.ready, picked),
          blocked: narrow(project, placedRows.blocked, picked),
          done: narrow(project, placedRows.done, picked),
        };
        listed = rows.ready;
        renderProject(
          main,
          project,
          rows,
          frozen,
          unfolded,
          listActions,
          editing,
          picked.length > 0
        );
      } else {
        listed = [];
        renderAll(main, projects, frozenAll, listActions, picked);
      }
    };
    if (editor) editor.moving(draw);
    else draw();
    if (editor && project) editor.update({ project, listed });
    restoreFocus(main, spot);
    // Set only when it changes: rewriting the same text makes a screen reader say it again.
    if (statusEl.textContent !== status) statusEl.textContent = status;
    quickAdd.setHidden(project === null || editor !== null);
    quickAdd.showTag(
      tagId === null ? null : (project?.tasks.find((t) => t.id === tagId)?.title ?? null)
    );
    menu.update();
    tagFilter.update(knownTags(scopeTasks()), picked, view.kind !== "all");
  }

  /** Tasks the filter reads: the open project's, or every project's in All projects. */
  function scopeTasks() {
    return view.kind === "all" ? projects.flatMap((p) => p.tasks) : (current()?.tasks ?? []);
  }

  /** Drops chosen tags the view no longer uses, and keeps the draft with them. */
  function syncFilter(): readonly string[] {
    const kept = keptTags(selected, knownTags(scopeTasks()));
    if (kept.length !== selected.length || kept.some((tag, i) => tag !== selected[i])) {
      selected = kept;
      keepDraft();
    }
    return selected;
  }

  /** The rows the filter leaves, and the task being edited so its row does not vanish. */
  function narrow(project: Project, ids: string[], picked: readonly string[]): string[] {
    if (!picked.length) return ids;
    const byId = new Map(project.tasks.map((t) => [t.id, t]));
    const keep = editor?.taskId;
    return ids.filter((id) => id === keep || matchesTags(byId.get(id)?.tags ?? [], picked));
  }

  const topEdge = () => Math.max(0, header?.getBoundingClientRect().bottom ?? 0);

  function doSettle() {
    // The row being edited stays where it is; closing the editor settles.
    if (editor) return;
    const anchor: Anchor = captureAnchor(main, topEdge());
    const project = current();
    const before = frozen;
    if (project) frozen = settle(project);
    else frozenAll = settleAll(projects);
    if (project && keeping)
      frozen = keepRow(frozen, before, keeping.shown, project, keeping.taskId);
    undo.clear();
    status = "";
    render();
    restoreAnchor(main, anchor);
  }
  const timer = createSettleTimer(SETTLE_DELAY, doSettle);

  // ---- Saving ----

  let queue: Promise<unknown> = Promise.resolve();

  const replace = (project: Project) => {
    projects = [...projects.filter((p) => p.id !== project.id), project].sort(byName);
  };

  /** Runs storage work after every write queued before it, so writes land in the order made. */
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };

  const commit: App["commit"] = (projectId, change, saved) =>
    queued(async () => {
      // The change is made to the project as stored, in the transaction that saves it, so what
      // another tab saved since this one last loaded is never written over.
      const updated = await updateProject(projectId, change);
      if (!updated) return null;
      const { before, after } = updated;
      replace(after);
      saved?.(before, after);
      alert(null);
      render();
      return { before, after };
    });

  async function toggle(projectId: string, taskId: string) {
    let restoring = false;
    try {
      await commit(
        projectId,
        (p) => {
          const task = p.tasks.find((t) => t.id === taskId);
          if (!task) return null;
          // Ticking again restores what it was, unless another tab has changed it since.
          const last = undo.get(taskId);
          restoring = last !== undefined && last.set === task.doneAt;
          const to = restoring ? last!.before : task.doneAt === null ? Date.now() : null;
          return to === null ? untick(p, taskId) : tick(p, taskId, to);
        },
        (before, after) => {
          if (restoring) undo.delete(taskId);
          const task = after.tasks.find((t) => t.id === taskId)!;
          if (!restoring)
            undo.set(taskId, {
              before: before.tasks.find((t) => t.id === taskId)!.doneAt,
              set: task.doneAt,
            });
          status = tickMessage(
            task,
            tickEffect(before, after, taskId),
            view.kind === "all" ? after.name : undefined
          );
          timer.poke();
        }
      );
    } catch (error) {
      failed("The tick", error);
    }
  }

  // ---- Views ----

  function setView(wanted: View) {
    closeEditor(false);
    const next = resolveView(wanted, projects, prefs.lastProject);
    const same = JSON.stringify(next) === JSON.stringify(view);
    if (!same) {
      tagId = null;
      view = next;
      remember();
    }
    timer.settleNow();
    if (!same) window.scrollTo({ top: 0, behavior: "instant" });
  }

  // ---- The editor ----

  const rowOf = (taskId: string) =>
    main.querySelector<HTMLElement>(`[data-row="${CSS.escape(taskId)}"]`);
  const focusOn = (key: string) => focusByKey(main, key);

  function openEditor(taskId: string, shown?: Sections) {
    const project = current();
    const task = project?.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (editor?.taskId === taskId) return editor.focusTitle();
    const top = rowOf(taskId)?.getBoundingClientRect().top;
    closeEditor(false);
    if (shown) {
      keeping = { taskId, shown };
      try {
        timer.settleNow();
      } finally {
        keeping = null;
      }
    }
    editor = createEditor(task, editorHooks, unsaved.get(taskId));
    render();
    editor.focusTitle();
    // Another task's editor closing above it would pull it up from under the pointer.
    const now = rowOf(taskId)?.getBoundingClientRect().top;
    if (top !== undefined && now !== undefined && now !== top)
      window.scrollBy({ top: now - top, behavior: "instant" });
    rowOf(taskId)?.scrollIntoView({ block: "nearest" });
  }

  /**
   * Saves what is typed, closes the editor and settles once the saves before it are done.
   * `focusRow` puts focus back on the task's title; without it, focus stays where it is.
   */
  function closeEditor(focusRow = true) {
    if (!editor) return;
    const closing = editor;
    const { taskId } = closing;
    const saved = closing.finish();
    editor = null;
    render();
    if (focusRow) focusOn(`title:${taskId}`);
    // Not saved: it opens again with what was typed, unless something else is open by then. The
    // text is kept for the next time the task is opened either way.
    void saved.then((ok) => {
      if (ok || editor || !current()?.tasks.some((t) => t.id === taskId)) return;
      editor = closing;
      render();
    });
    void queue.then(() => {
      if (!editor) timer.settleNow();
    });
  }

  // A tap outside the open task saves and closes it. The tick on that task stays, and a tap on
  // another title or chevron opens that one (its own click) instead of only closing. The path is read here
  // because a suggestion removes itself during the click, before this runs.
  // Text selected by a drag that ends outside the task is not a tap outside it.
  let pressedInside = false;
  const inOpenTask = (e: Event) =>
    e
      .composedPath()
      .some((node) => node instanceof Element && node.matches("[data-editing], dialog"));
  document.addEventListener("pointerdown", (e) => (pressedInside = inOpenTask(e)), true);
  document.addEventListener("click", (e) => {
    if (!editor || inOpenTask(e) || (e.detail > 0 && pressedInside)) return;
    const path = e.composedPath();
    if (path.some((node) => node instanceof Element && node.matches(".tasks-title, .tasks-open")))
      return;
    closeEditor(false);
  });
  // The second tap of a double tap on a tick box. The first may have closed the open task and
  // moved the rows, and the tap is not for the row that came under it.
  let lastTick: { x: number; y: number; at: number; row: string | undefined } | null = null;
  main.addEventListener(
    "click",
    (e) => {
      const box = e.target instanceof Element ? e.target.closest(".tasks-tick") : null;
      if (!box || e.detail === 0) return;
      const row = box.closest<HTMLElement>("[data-row]")?.dataset.row;
      const again =
        lastTick !== null &&
        e.timeStamp - lastTick.at < DOUBLE_TAP &&
        Math.hypot(e.clientX - lastTick.x, e.clientY - lastTick.y) < 16;
      if (again && row !== lastTick!.row) {
        e.stopImmediatePropagation();
        return;
      }
      lastTick = { x: e.clientX, y: e.clientY, at: e.timeStamp, row };
    },
    true
  );
  // Escape closes it from anywhere in its row.
  main.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || composing(e)) return;
    if (!editor || !(e.target as Element).closest("[data-editing]")) return;
    e.preventDefault();
    closeEditor();
  });

  /** Commits a change to the open project; a failure is said in the alert line. */
  async function change(
    what: string,
    run: (p: Project) => Project | null,
    saved?: (before: Project, after: Project) => void
  ) {
    const project = current();
    if (!project) return null;
    try {
      return await commit(project.id, run, saved);
    } catch (error) {
      failed(what, error);
      return null;
    }
  }
  const has = (p: Project, ...ids: string[]) => ids.every((id) => p.tasks.some((t) => t.id === id));
  const titleIn = (p: Project | null, id: string | undefined) =>
    p?.tasks.find((t) => t.id === id)?.title ?? "";

  /**
   * Moves a ready task among the listed ready tasks, then puts the frozen rows in the new order.
   * Resolves with the title of the task the move stopped below, if it stopped.
   */
  async function move(taskId: string, how: (p: Project) => MoveResult): Promise<string | null> {
    let stoppedBy: string | undefined;
    let after: Project | null = null;
    await change(
      "The move",
      (p) => {
        if (!has(p, taskId)) return null;
        const result = how(p);
        stoppedBy = result.stoppedBy;
        after = result.project;
        return result.project;
      },
      () => {
        if (after) frozen = reorder(frozen, after);
      }
    );
    rowOf(taskId)?.scrollIntoView({ block: "nearest" });
    return stoppedBy === undefined ? null : titleIn(current(), stoppedBy);
  }

  /** A move by drag or keyboard: one that stops says so in the status line. */
  async function moveInList(taskId: string, how: (p: Project) => MoveResult) {
    const stopped = await move(taskId, how);
    if (!stopped) return;
    status = `${titleIn(current(), taskId)} needs ${stopped}`;
    render();
  }

  /** The editor's Delete: asks first. */
  async function removeTask(taskId: string) {
    const project = current();
    const task = project?.tasks.find((t) => t.id === taskId);
    if (!project || !task) return;
    const passes =
      task.doneAt === null &&
      task.after.length > 0 &&
      project.tasks.some((t) => t.after.includes(taskId));
    const ok = await confirmAction(
      "Delete task",
      `Delete “${task.title}”?${passes ? " The tasks after it will come after what it came after." : ""} This cannot be undone.`,
      "Delete"
    );
    if (!ok) return;
    // Focus goes to the row below, or above, once it is gone.
    const row = rowOf(taskId);
    const near = [row?.nextElementSibling, row?.previousElementSibling]
      .map((e) => (e as HTMLElement | null)?.dataset.row)
      .find((id) => id !== undefined);
    let done = null;
    try {
      done = await commit(
        project.id,
        (p) => (has(p, taskId) ? deleteTask(p, taskId) : null),
        () => {
          if (editor?.taskId === taskId) editor = null;
        }
      );
    } catch (error) {
      failed("Deleting the task", error);
    }
    if (!done) return;
    timer.settleNow();
    if (near) focusOn(`title:${near}`);
  }

  /**
   * Saves a task's title and note, or keeps them in `unsaved` and says so. With `onto`, only the
   * fields stored as they were when the text was typed.
   */
  async function saveTyped(u: Unsaved, onto = false): Promise<boolean> {
    try {
      await commit(u.projectId, (p) => {
        const task = p.tasks.find((t) => t.id === u.taskId);
        if (!task) return null;
        const keep = (field: "title" | "note") => onto && task[field] !== u.base[field];
        return editTask(
          p,
          u.taskId,
          keep("title") ? task.title : u.title,
          keep("note") ? task.note : u.note
        );
      });
    } catch (error) {
      unsaved.set(u.taskId, u);
      keepDraft();
      alert(
        `“${u.title}” could not be saved. What you typed is kept here and saved with your next change to it. ${error instanceof Error ? error.message : ""}`.trim()
      );
      return false;
    }
    if (unsaved.delete(u.taskId)) keepDraft();
    return true;
  }

  const editorHooks: EditorHooks = {
    async save(taskId, typed, base) {
      const project = current();
      return project ? saveTyped({ projectId: project.id, taskId, ...typed, base }) : true;
    },
    addNextStep(taskId) {
      closeEditor(false);
      setTag(taskId);
    },
    async moveToTop(taskId) {
      const shown = [...listed];
      const stopped = await move(taskId, (p) => moveToTop(p, taskId, shown));
      editor?.say(stopped ? `Needs ${stopped}` : null);
    },
    remove: (taskId) => void removeTask(taskId),
    async link(taskId, afterId) {
      let loop = false;
      await change("The link", (p) => {
        if (!has(p, taskId, afterId)) return null;
        loop = wouldLoop(p, taskId, afterId);
        return addLink(p, taskId, afterId);
      });
      const project = current();
      editor?.say(
        loop
          ? `${titleIn(project, taskId)} cannot need ${titleIn(project, afterId)}: that would make a loop.`
          : null
      );
    },
    unlink(taskId, afterId) {
      void change("The link", (p) => (has(p, taskId) ? removeLink(p, taskId, afterId) : null));
    },
    addBefore(taskId, title) {
      const id = newId();
      const tags = selected;
      void change("The task", (p) =>
        has(p, taskId) ? addTaskBefore(p, id, title, taskId, tags) : null
      );
    },
    addAfter(taskId, title) {
      const id = newId();
      const tags = selected;
      void change("The task", (p) =>
        has(p, taskId) ? addTaskUnlocked(p, id, title, taskId, tags) : null
      );
    },
    setTags(taskId, tags) {
      return change("The tags", (p) => (has(p, taskId) ? setTaskTags(p, taskId, tags) : null));
    },
  };

  // ---- Dragging ----

  const drag = bindDrag(main, {
    drop(taskId, rows, gap) {
      const project = current();
      if (!project) return;
      const target = dropTarget(rows, new Set(readyIds(project)), taskId, gap);
      if (target === null) return;
      void moveInList(taskId, (p) => moveNextTo(p, taskId, rows, target));
    },
    ended() {
      if (!drawLater) return;
      drawLater = false;
      render();
    },
    edges: () => ({ top: topEdge(), bottom: bottom.getBoundingClientRect().top }),
  });

  const listActions = {
    toggle: (projectId: string, taskId: string) => void toggle(projectId, taskId),
    open(projectId: string, taskId: string) {
      if (view.kind !== "all") return openEditor(taskId);
      // The row stays in Ready, where All projects showed it, even if it was ticked.
      const project = find(projectId);
      const ready = project ? placeAllRows(frozenAll, project) : [];
      setView({ kind: "ready", projectId });
      openEditor(taskId, { ready, blocked: [], done: [] });
    },
    close: () => closeEditor(false),
    fold(section: "ready" | "blocked" | "done", open: boolean) {
      const project = current();
      if (!project) return;
      changePrefs((p) =>
        withUnfolded(p, project.id, { ...unfoldedIn(p, project.id), [section]: open })
      );
      render();
    },
    openProject: (projectId: string) => setView({ kind: "ready", projectId }),
    step(taskId: string, how: "up" | "down") {
      const shown = [...listed];
      const by = how === "up" ? moveUp : moveDown;
      void moveInList(taskId, (p) => by(p, taskId, shown));
    },
  };

  // ---- Quick-add ----

  const quickAdd = bindQuickAdd({
    async add(title) {
      const project = current();
      if (!project) return false;
      timer.settleNow();
      const id = newId();
      let tag: string | null = null;
      try {
        const done = await commit(
          project.id,
          (p) => {
            // Read in the save's turn: the task added just before may have taken the tag.
            tag = tagId !== null && p.tasks.some((t) => t.id === tagId) ? tagId : null;
            const tags = selected;
            return tag === null
              ? addTask(p, id, title, tags)
              : addTaskAfter(p, id, title, tag, tags);
          },
          () => {
            if (tag !== null && tagId === tag) tagId = id;
          }
        );
        // The new task joins the layout where it is shown, so a tick on it keeps it there.
        if (done) timer.settleNow();
        // A next step goes straight to Blocked, which unfolds to show it.
        const now = current();
        if (done && now && !readyIds(now).includes(id) && !unfoldedIn(prefs, now.id).blocked) {
          changePrefs((p) => withUnfolded(p, now.id, { ...unfoldedIn(p, now.id), blocked: true }));
          render();
        }
        // Shown, and lit for a moment, so it is plain which row to tap for its details.
        const added = main.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
        if (done && added) {
          added.scrollIntoView({ block: "nearest" });
          added.dataset.added = "";
        }
        return done !== null;
      } catch (error) {
        failed("The task", error);
        return false;
      }
    },
    removeTag() {
      tagId = null;
      render();
    },
  });

  function setTag(taskId: string | null) {
    timer.settleNow();
    tagId = taskId;
    render();
    byId("add-input").focus();
  }

  // ---- Projects ----

  const names = (except?: string) =>
    new Set(projects.filter((p) => p.id !== except).map((p) => p.name));
  const checkName = (except?: string) => (text: string) =>
    !text
      ? "A project needs a name."
      : names(except).has(text)
        ? "Another project has that name."
        : null;

  async function newProject() {
    const name = await askText({
      title: "New project",
      label: "Name",
      value: freeName("Project", names()),
      confirm: "Create",
      check: checkName(),
    });
    if (name === null) return;
    const project: Project = { id: newId(), name, tasks: [] };
    try {
      await saveProject(project);
    } catch (error) {
      return failed("The project", error);
    }
    projects = [...projects, project].sort(byName);
    alert(null);
    setView({ kind: "ready", projectId: project.id });
  }

  async function rename() {
    const project = current();
    if (!project) return;
    const name = await askText({
      title: "Rename project",
      label: "Name",
      value: project.name,
      confirm: "Rename",
      check: checkName(project.id),
    });
    if (name === null || name === project.name) return;
    try {
      await commit(project.id, (p) => ({ ...p, name }));
    } catch (error) {
      failed("The name", error);
    }
  }

  async function remove() {
    const project = current();
    if (!project) return;
    const count = project.tasks.length;
    const ok = await confirmAction(
      "Delete project",
      `Delete “${project.name}”${count ? ` and its ${count} task${count === 1 ? "" : "s"}` : ""}? This cannot be undone.`,
      "Delete"
    );
    if (!ok) return;
    let replacement: Project | null;
    try {
      replacement = await queued(() => deleteProject(project.id, newId));
    } catch (error) {
      return failed("Deleting the project", error);
    }
    // Read the list again: another tab may have made a project this one has not seen yet.
    let loaded: Loaded | null = null;
    try {
      loaded = await queued(() => loadProjects(newId));
    } catch {
      // Then the list this tab has will do.
    }
    if (loaded && !loaded.ok) return location.reload();
    if (loaded) projects = loaded.projects;
    else {
      projects = projects.filter((p) => p.id !== project.id);
      if (replacement) projects.push(replacement);
      projects.sort(byName);
      if (!projects.length) return location.reload();
    }
    changePrefs((p) => prunePrefs(p, projects));
    alert(null);
    setView(resolveView(null, projects, prefs.lastProject));
  }

  function exportAll() {
    const file = exportFile(projects, new Date());
    downloadText(file.filename, file.text, "application/json");
  }

  async function importFile() {
    const [file] = await pickFiles(".json,application/json");
    if (!file) return;
    const result = parseImport(await file.text(), projects, newId);
    if (!result.ok)
      return showProblems("Nothing imported", `${file.name} was not imported:`, result.problems);
    try {
      await queued(() => saveProjects(result.projects, result.replace));
    } catch (error) {
      return failed("The import", error);
    }
    projects = [...projects.filter((p) => p.id !== result.replace), ...result.projects].sort(
      byName
    );
    changePrefs((p) => prunePrefs(p, projects));
    alert(null);
    setView({ kind: "ready", projectId: result.projects[0].id });
  }

  const tagFilter = bindTagFilter({
    set(tags) {
      selected = [...tags];
      remember();
      render();
    },
    rename: (tag) => void renameOneTag(tag),
    remove: (tag) => void removeOneTag(tag),
  });

  async function renameOneTag(from: string) {
    if (view.kind === "all") return;
    const name = await askText({
      title: "Rename tag",
      label: "Name",
      value: from,
      confirm: "Rename",
      check(text) {
        const trimmed = text.trim().replace(/\s+/g, " ");
        if (!trimmed) return "Type a name.";
        if (trimmed.length > TAG_MAX) return `Keep it to ${TAG_MAX} characters.`;
        return null;
      },
    });
    const cleaned = name === null ? null : cleanTag(name);
    if (!cleaned || cleaned === from) return;
    await change(
      "The tag",
      (p) => renameTag(p, from, cleaned),
      (_before, after) => {
        const adopted = adoptTag(knownTags(after.tasks), cleaned);
        if (!adopted) return;
        const next: string[] = [];
        for (const tag of selected) {
          const spelled = sameTag(tag, from) ? adopted : tag;
          if (!next.some((t) => sameTag(t, spelled))) next.push(spelled);
        }
        selected = next;
        remember();
      }
    );
  }

  async function removeOneTag(tag: string) {
    if (view.kind === "all") return;
    const ok = await confirmAction(
      "Delete tag",
      `Delete the tag “${tag}”? It will be taken off every task. This cannot be undone.`,
      "Delete"
    );
    if (!ok) return;
    await change("The tag", (p) => deleteTag(p, tag));
  }

  const menu = bindProjectMenu({
    projects: () => projects,
    view: () => view,
    openAll: () => setView({ kind: "all" }),
    openProject: (id) => setView({ kind: "ready", projectId: id }),
    newProject: () => void newProject(),
    rename: () => void rename(),
    remove: () => void remove(),
    exportAll,
    importFile: () => void importFile(),
  });

  /**
   * Another tab saved, or this one is shown again: show what is stored now, keeping the frozen
   * layout, in the stored order (another tab may have moved tasks), as a move does.
   */
  async function reload(onFailure: () => void) {
    let loaded;
    try {
      loaded = await queued(() => loadProjects(newId));
    } catch {
      return;
    }
    if (!loaded.ok) return onFailure();
    projects = loaded.projects;
    dropGone();
    const next = resolveView(view, projects, prefs.lastProject);
    if (JSON.stringify(next) !== JSON.stringify(view)) return setView(next);
    const project = current();
    if (project) frozen = reorder(frozen, project);
    else
      frozenAll = Object.fromEntries(
        Object.entries(frozenAll).map(([id, f]) => {
          const p = find(id);
          return [id, p ? reorder(f, p) : f];
        })
      );
    render();
  }

  // What is typed in the editor and not saved yet is saved before the tab is left or closed. A
  // save started as the page goes may never finish, so the draft has the text as well.
  function leaving() {
    const typed = editor?.unsaved();
    const project = current();
    if (editor && typed && project) {
      const { taskId } = editor;
      unsaved.set(taskId, { projectId: project.id, taskId, ...typed.typed, base: typed.base });
      keepDraft();
    }
    void editor?.flush();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") leaving();
  });
  window.addEventListener("pagehide", leaving);
  // Closing the tab loses the draft too.
  window.addEventListener("beforeunload", (e) => {
    if (unsaved.size) e.preventDefault();
  });

  // Keeps the list clear of the field at the bottom, whatever its height.
  const bottom = byId("bottom");
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--tasks-bottom", `${bottom.offsetHeight}px`);
  }).observe(bottom);
  followKeyboard(main);

  remember();
  doSettle();
  // Typed just before a reload, or when the store refused it.
  for (const u of [...unsaved.values()]) void saveTyped(u, true);

  const app: App = {
    projects: () => projects,
    view: () => view,
    project: current,
    commit,
    settleNow: () => timer.settleNow(),
    render,
    setView,
    setTag,
    openEditor,
    closeEditor: () => closeEditor(),
    alert,
  };
  return { app, reload };
}
