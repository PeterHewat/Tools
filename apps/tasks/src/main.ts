import { bindToolHelp, byId, registerServiceWorker } from "@tools/ui";

bindToolHelp("tasks");
byId("app").textContent = "Nothing here yet.";

registerServiceWorker();
