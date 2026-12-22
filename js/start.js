import { mayReload, reloadFresh } from "./update.js";

// Shortly after a deploy the browser can hold a mix of old and new files. Then this import fails.
import("./ui.js").then((ui) => ui.main()).catch(() => { if (mayReload()) reloadFresh(); });
