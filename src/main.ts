import { bootPlatform } from "./platform";
import { registerServiceWorker } from "./platform/sw";

// Desktop app: personal data and settings come from the local database (user.db) before the app
// starts; in the browser this resolves at once. The app itself is in app.ts.
void bootPlatform().finally(() => import("./app"));
registerServiceWorker();
