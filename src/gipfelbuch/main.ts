/**
 * Entry of the Gipfelbuch page (gipfelbuch.html). Desktop app: settings – the Gipfelbuch among
 * them – come from the local database first, links go to the system browser.
 */
import "../styles/tokens.css";
import "../styles/app.css";
import "../styles/hikelog.css";
import "../styles/settings.css";
import "./gipfelbuch.css";
import { wireDesktop } from "../platform/files";
import { bootUserData } from "../platform/user";
import { registerServiceWorker } from "../platform/sw";

wireDesktop();
void bootUserData()
  .catch(() => undefined)
  .finally(() => import("./page").then((m) => m.mountGipfelbuch()));
registerServiceWorker();
