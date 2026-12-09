import { bindToolHelp, byId, registerServiceWorker } from "@tools/ui";

bindToolHelp("diff");
byId("app").textContent = "Nothing here yet.";

registerServiceWorker();
