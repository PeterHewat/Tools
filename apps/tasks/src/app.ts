/**
 * The running app: the projects as stored, the view, the frozen layout and what is waiting to
 * settle. Every change to a project goes through `commit`, which saves it first and shows it only
 * once it is saved; a save that fails leaves the screen as stored and says so. The task editor
 * (`editor.ts`) and dragging (`drag.ts`) report what the person did; this decides what it does.
 */
import { byId, downloadText, pickFiles } from "@tools/ui";
import { askText, confirmAction, showProblems } from "./dialogs.js";
import { bindDrag } from "./drag.js";
import { dropTarget } from "./drop.js";
import { createEditor, type Editor, type EditorHooks, type Move } from "./editor.js";
import { byName } from "./format.js";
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
  settleGoal,
  tickEffect,
  tickMessage,
} from "./layout.js";
import {
  type Anchor,
  captureAnchor,
  focusByKey,
  focusKey,
  renderAll,
  renderGoal,
  renderProject,
  restoreAnchor,
  restoreFocus,
} from "./list.js";
import {
  addLink,
  addTask,
  addTaskAfter,
  addTaskBefore,
  deleteTask,
  editTask,
  goalSet,
  type MoveResult,
  moveDown,
  moveNextTo,
  moveToTop,
  moveUp,
  newId,
  readyIds,
  removeLink,
  tick,
  untick,
  wouldLoop,
} from "./model.js";
import {
  type Prefs,
  prunePrefs,
  resolveView,
  unfoldedIn,
  type View,
  withUnfolded,
  writePrefs,
  writeView,
} from "./prefs.js";
import { bindQuickAdd } from "./quick-add.js";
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
import type { Project, Task } from "./types.js";

/** How long after the last tick the view settles, counting only time with nothing held. */
const SETTLE_DELAY = 3000;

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
  /** Opens a project's Ready view, the Goal view or All projects (settles first). */
  setView(view: View): void;
  /** Puts an "after <task>" tag in the quick-add field (Add next step), or removes it. */
  setTag(taskId: string | null): void;
  /**
   * Opens a task's editor in its row, in the open project. It settles first, all but the row,
   * which stays where it is shown (`shown`, by default the rows as last drawn).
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
  draftOk: boolean
) {
  let projects = [...initial].sort(byName);
  let prefs = prunePrefs(prefsIn, projects);
  if (prefs !== prefsIn) writePrefs(prefs);
  let view = resolveView(stored, projects, prefs.lastProject);
  let frozen: Frozen = EMPTY_FROZEN;
  let frozenAll: FrozenAll = {};
  /**
   * For each task ticked or unticked since the last settle, by task ID: the done state it had
   * before and the one this tab gave it. Ticking it again restores `before` while it still has
   * `set` (no other tab has changed it since).
   */
  const undo = new Map<string, { before: number | null; set: number | null }>();
  /** Tasks added in the quick-add field while it still has focus: shown where they were put. */
  const placed = new Set<string>();
  let tagId: string | null = null;
  let status = "";
  let editor: Editor | null = null;
  /** The ready rows the view lists, as last drawn: what moves count. */
  let listed: string[] = [];
  /** A redraw held back while a row is dragged. */
  let drawLater = false;
  /** The open project's rows as last drawn, or null in All projects. */
  let lastRows: Sections | null = null;
  /** The row the next settle leaves where it is shown (a task being opened). */
  let keeping: { taskId: string; shown: Sections } | null = null;

  const main = byId("app");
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

  /** Keeps the view in the tab's draft and the project in the prefs. */
  function remember() {
    if (draftOk) writeView(view);
    if (view.kind !== "all" && prefs.lastProject !== view.projectId) {
      prefs = { ...prefs, lastProject: view.projectId };
      writePrefs(prefs);
    }
  }

  // ---- Drawing ----

  /** The Goal view's goal, or null in any other view. */
  const goalId = () => (view.kind === "goal" ? view.goalId : null);
  const goalOf = (project: Project | null): Task | null =>
    project?.tasks.find((t) => t.id === goalId()) ?? null;

  function render() {
    if (drag.active()) {
      drawLater = true;
      return;
    }
    const spot = focusKey();
    const project = current();
    // The tag goes when its task does.
    if (tagId !== null && !project?.tasks.some((t) => t.id === tagId)) tagId = null;
    // So does the editor (deleted here or in another tab), without saving.
    if (editor && !project?.tasks.some((t) => t.id === editor!.taskId)) editor = null;
    let goal = goalOf(project);
    if (project && view.kind === "goal" && !goal) {
      // The goal was deleted: back to Ready.
      view = { kind: "ready", projectId: project.id };
      tagId = null;
      placed.clear();
      frozen = settle(project);
      remember();
    }
    goal = goalOf(project);
    const editing = editor && { taskId: editor.taskId, element: editor.element };
    const draw = () => {
      if (project && goal) {
        const rows = placeRows(frozen, project, placed, new Set(goalSet(project, goal.id)));
        listed = goal.doneAt === null ? rows.ready : [];
        lastRows = rows;
        renderGoal(main, project, goal, rows, frozen, listActions, editing);
      } else if (project) {
        const unfolded = unfoldedIn(prefs, project.id);
        const rows = placeRows(frozen, project, placed, undefined, unfolded.blocked);
        listed = rows.ready;
        lastRows = rows;
        renderProject(main, project, rows, frozen, unfolded, listActions, editing);
      } else {
        listed = [];
        lastRows = null;
        renderAll(main, projects, frozenAll, listActions);
      }
    };
    if (editor) editor.moving(draw);
    else draw();
    if (editor && project) editor.update({ project, listed, isGoal: goal?.id === editor.taskId });
    restoreFocus(main, spot);
    // Set only when it changes: rewriting the same text makes a screen reader say it again.
    if (statusEl.textContent !== status) statusEl.textContent = status;
    quickAdd.setHidden(
      project === null || editor !== null || (goal !== null && goal.doneAt !== null)
    );
    quickAdd.showTag(
      tagId === null ? null : (project?.tasks.find((t) => t.id === tagId)?.title ?? null)
    );
    menu.update();
  }

  const topEdge = () => Math.max(0, header?.getBoundingClientRect().bottom ?? 0);

  function doSettle() {
    // The row being edited stays where it is; closing the editor settles.
    if (editor) return;
    const anchor: Anchor = captureAnchor(main, topEdge());
    const project = current();
    const goal = goalOf(project);
    const before = frozen;
    if (project && goal) frozen = settleGoal(project, goal.id, placed);
    else if (project) frozen = settle(project, placed);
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
      placed.clear();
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

  function openEditor(taskId: string, shown: Sections | null = lastRows) {
    const project = current();
    const task = project?.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (editor?.taskId === taskId) return editor.focusTitle();
    closeEditor(false);
    // Everything else settles; the row stays where it is shown until the editor closes.
    keeping = shown && { taskId, shown };
    try {
      timer.settleNow();
    } finally {
      keeping = null;
    }
    editor = createEditor(task, editorHooks);
    render();
    editor.focusTitle();
    rowOf(taskId)?.scrollIntoView({ block: "nearest" });
  }

  /**
   * Saves what is typed, closes the editor and settles once the saves before it are done.
   * `focusRow` puts focus back on the task's title.
   */
  function closeEditor(focusRow = true) {
    if (!editor) return;
    const { taskId } = editor;
    editor.flush();
    editor = null;
    render();
    if (focusRow) focusOn(`title:${taskId}`);
    void queue.then(() => {
      if (!editor) timer.settleNow();
    });
  }

  /** Commits a change to the open project; a failure is said in the alert line. */
  async function change(what: string, run: (p: Project) => Project | null, saved?: () => void) {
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

  const moves: Record<Move, (p: Project, id: string, l: string[]) => MoveResult> = {
    up: moveUp,
    down: moveDown,
    top: moveToTop,
  };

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
    const wasGoal = view.kind === "goal" && view.goalId === taskId;
    const done = await change(
      "Deleting the task",
      (p) => (has(p, taskId) ? deleteTask(p, taskId) : null),
      () => {
        editor = null;
      }
    );
    if (!done) return;
    if (wasGoal && project) setView({ kind: "ready", projectId: project.id });
    else timer.settleNow();
    if (near) focusOn(`title:${near}`);
  }

  const editorHooks: EditorHooks = {
    save: (taskId, title, note) =>
      change("The task", (p) => (has(p, taskId) ? editTask(p, taskId, title, note) : null)),
    close: () => closeEditor(),
    addNextStep(taskId) {
      closeEditor(false);
      // The Goal view of a done goal has no quick-add field: the chain is typed in Ready.
      const project = current();
      const goal = goalOf(project);
      if (project && goal && goal.doneAt !== null)
        setView({ kind: "ready", projectId: project.id });
      setTag(taskId);
    },
    focus(taskId) {
      const project = current();
      if (!project) return;
      setView({ kind: "goal", projectId: project.id, goalId: taskId });
      focusOn(`title:${taskId}`);
    },
    async move(taskId, how) {
      const shown = [...listed];
      const stopped = await move(taskId, (p) => moves[how](p, taskId, shown));
      editor?.say(stopped ? `Comes after ${stopped}` : null);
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
        loop ? `${titleIn(project, afterId)} comes after this, so this cannot come after it.` : null
      );
    },
    unlink(taskId, afterId) {
      void change("The link", (p) => (has(p, taskId) ? removeLink(p, taskId, afterId) : null));
    },
    addBefore(taskId, title) {
      const id = newId();
      void change("The task", (p) => (has(p, taskId) ? addTaskBefore(p, id, title, taskId) : null));
    },
  };

  // ---- Dragging ----

  const drag = bindDrag(main, {
    drop(taskId, rows, gap) {
      const project = current();
      if (!project) return;
      const target = dropTarget(rows, new Set(readyIds(project)), taskId, gap);
      if (target === null) return;
      void move(taskId, (p) => moveNextTo(p, taskId, rows, target)).then((stopped) => {
        if (!stopped) return;
        status = `${titleIn(current(), taskId)} comes after ${stopped}`;
        render();
      });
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
    fold(section: "blocked" | "done", open: boolean) {
      const project = current();
      if (!project) return;
      prefs = withUnfolded(prefs, project.id, {
        ...unfoldedIn(prefs, project.id),
        [section]: open,
      });
      writePrefs(prefs);
      render();
    },
    openProject: (projectId: string) => setView({ kind: "ready", projectId }),
    closeGoal() {
      const project = current();
      const goal = goalId();
      if (!project) return;
      setView({ kind: "ready", projectId: project.id });
      if (goal) focusOn(`title:${goal}`);
    },
  };

  // ---- Quick-add ----

  const quickAdd = bindQuickAdd({
    async add(title) {
      const project = current();
      if (!project) return false;
      timer.settleNow();
      const id = newId();
      placed.add(id);
      let tag: string | null = null;
      try {
        const done = await commit(
          project.id,
          (p) => {
            // Read in the save's turn: the task added just before may have taken the tag.
            tag = tagId !== null && p.tasks.some((t) => t.id === tagId) ? tagId : null;
            if (tag !== null) return addTaskAfter(p, id, title, tag);
            // In the Goal view, the goal comes after a task added without a tag.
            const goal = p.tasks.find((t) => t.id === goalId());
            return goal ? addTaskBefore(p, id, title, goal.id) : addTask(p, id, title);
          },
          () => {
            if (tag !== null && tagId === tag) tagId = id;
            if (!quickAdd.focused()) placed.delete(id);
          }
        );
        if (!done) placed.delete(id);
        main
          .querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
          ?.scrollIntoView({ block: "nearest" });
        return done !== null;
      } catch (error) {
        placed.delete(id);
        failed("The task", error);
        return false;
      }
    },
    removeTag() {
      tagId = null;
      render();
    },
    blurred() {
      if (!placed.size) return;
      placed.clear();
      timer.settleSoon();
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
    prefs = prunePrefs(prefs, projects);
    writePrefs(prefs);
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
    prefs = prunePrefs(prefs, projects);
    writePrefs(prefs);
    alert(null);
    setView({ kind: "ready", projectId: result.projects[0].id });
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

  // What is typed in the editor and not saved yet is saved before the tab is left or closed.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") editor?.flush();
  });
  window.addEventListener("pagehide", () => editor?.flush());

  // Keeps the list clear of the field at the bottom, whatever its height.
  const bottom = byId("bottom");
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--tasks-bottom", `${bottom.offsetHeight}px`);
  }).observe(bottom);
  followKeyboard(main);

  remember();
  doSettle();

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
