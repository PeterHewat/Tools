import { bindToolHelp, byId, downloadText, registerServiceWorker } from "@tools/ui";
import { startApp } from "./app.js";
import { confirmAction } from "./dialogs.js";
import { newId } from "./model.js";
import { readPrefs, readView } from "./prefs.js";
import { clearProjects, loadProjects, onStoreChange, type StoreFailure } from "./store.js";
import { storedDump } from "./transfer.js";

bindToolHelp("tasks");
registerServiceWorker();

const main = byId("app");

/** Nothing but the header controls and this message: the project list cannot be used. */
function stop(...parts: HTMLElement[]) {
  byId<HTMLButtonElement>("project-button").disabled = true;
  byId("add-form").hidden = true;
  const box = document.createElement("div");
  box.className = "tasks-failure";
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
  const list = document.createElement("ul");
  for (const problem of failure.problems) {
    const li = document.createElement("li");
    li.textContent = problem;
    list.append(li);
  }
  const download = document.createElement("button");
  download.type = "button";
  download.className = "ui-btn ui-btn--primary";
  download.textContent = "Download what is stored";
  download.addEventListener("click", () => {
    const file = storedDump(failure.records, new Date());
    downloadText(file.filename, file.text, "application/json");
  });
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "ui-btn tasks-danger";
  clear.textContent = "Clear storage";
  clear.addEventListener("click", async () => {
    const ok = await confirmAction(
      "Clear storage",
      "Delete every project and task stored in this browser? Download them first if you may want them.",
      "Clear"
    );
    if (!ok) return;
    await clearProjects();
    location.reload();
  });
  const actions = document.createElement("div");
  actions.className = "tasks-failure-actions";
  actions.append(download, clear);
  stop(
    p("Your tasks cannot be read", "h2"),
    p(
      "What is stored in this browser was saved in a format this version of Tasks does not read. Download it as it is, then clear storage to start again."
    ),
    list,
    actions
  );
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
