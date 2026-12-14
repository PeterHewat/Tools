import { bindToolHelp, byId, registerServiceWorker, showStoreFailure } from "@tools/ui";
import { startApp } from "./app.js";
import { newId } from "./model.js";
import { readPrefs, readView } from "./prefs.js";
import { clearProjects, loadProjects, onStoreChange, type StoreFailure } from "./store.js";

bindToolHelp("tasks");
registerServiceWorker();

const main = byId("app");

/** The project menu and the add form are off: the project list cannot be used. */
function stopControls() {
  byId<HTMLButtonElement>("project-button").disabled = true;
  byId("add-form").hidden = true;
}

/** Nothing but the header controls and this message: the project list cannot be used. */
function stop(...parts: HTMLElement[]) {
  stopControls();
  const box = document.createElement("div");
  box.className = "ui-failure";
  box.append(...parts);
  main.replaceChildren(box);
}

const p = (text: string, tag: "p" | "h2" = "p") => {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
};

/** What is stored cannot be read by this version: offer it as it is, then a way to start again. */
function showFailure(failure: StoreFailure) {
  showStoreFailure(main, {
    title: "Your tasks cannot be read",
    intro:
      "What is stored in this browser was saved in a format this version of Tasks does not read. Download it as it is, then clear storage to start again.",
    problems: failure.problems,
    records: failure.records,
    dumpName: "tasks",
    clearMessage:
      "Delete every project and task stored in this browser? Download them first if you may want them.",
    clear: clearProjects,
    onStop: stopControls,
  });
}

async function boot() {
  let loaded;
  try {
    loaded = await loadProjects(newId);
  } catch (error) {
    stop(
      p("Tasks cannot open its storage", "h2"),
      p(
        `${error instanceof Error ? error.message : String(error)} Tasks keeps everything in this browser's storage, which may be blocked in a private window or by site settings.`
      )
    );
    return;
  }
  if (!loaded.ok) return showFailure(loaded);
  const draft = readView();
  const { app, reload } = startApp(
    loaded.projects,
    readPrefs(),
    draft.view,
    draft.tags,
    draft.unsaved,
    !draft.error
  );
  if (draft.error) app.alert(draft.error);
  const refresh = () =>
    void reload(() => {
      // Another tab saved in a format this one does not read: reloading shows what to do.
      location.reload();
    });
  onStoreChange(refresh);
  // A page restored from the back-forward cache, or a tab shown again, may have missed a change.
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
}

void boot();
