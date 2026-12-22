/**
 * Notes: boot. Reads every note, then starts the app; what is stored but cannot be read gets the
 * failure screen, and a browser with no IndexedDB gets one note kept in the tab's draft.
 */
import { bindToolHelp, byId, registerServiceWorker, showStoreFailure } from "@tools/ui";
import { startApp } from "./app.js";
import { clearNotes, loadNotes, persist } from "./store.js";

bindToolHelp("notes");
registerServiceWorker();

/** Everything that acts on the notes is off once the failure screen shows. */
function stopControls() {
  for (const id of [
    "list-button",
    "new-button",
    "view-edit",
    "view-split",
    "view-preview",
    "preview-toggle",
    "settings-button",
    "more-button",
  ])
    byId<HTMLButtonElement>(id).disabled = true;
}

async function boot() {
  // Pressed before the notes are read, New note opens one as soon as they are.
  const newButton = byId<HTMLButtonElement>("new-button");
  let pressedEarly = false;
  const early = () => (pressedEarly = true);
  newButton.addEventListener("click", early);
  let loaded;
  try {
    loaded = await loadNotes();
  } catch (error) {
    // No IndexedDB here (blocked site data, some private windows): the bar says why.
    startApp({ notes: [], storage: false, storageError: error });
    return;
  }
  if (!loaded.ok) {
    showStoreFailure(byId("app"), {
      title: "Your notes cannot be read",
      intro:
        "What is stored in this browser was saved in a format this version of Notes does not read. Download it as it is, then clear storage to start again.",
      problems: loaded.problems,
      records: loaded.records,
      dumpName: "notes",
      clearMessage:
        "Delete every note stored in this browser? Download them first if you may want them.",
      clear: clearNotes,
      onStop: stopControls,
    });
    return;
  }
  persist();
  newButton.removeEventListener("click", early);
  startApp({ notes: loaded.notes, storage: true });
  if (pressedEarly) newButton.click();
}

void boot();
