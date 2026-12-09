import { bindToolHelp, byId, registerServiceWorker } from "@tools/ui";

bindToolHelp("notes");
byId("app").textContent = "Nothing here yet.";

registerServiceWorker();
