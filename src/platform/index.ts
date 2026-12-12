export { isTauri, invoke, tileSchemeUrl, TILE_SCHEME } from "./native";
export { nativeCachedJson } from "./api";
export {
  bootUserData,
  initialUser,
  nativeUserStore,
  persistUser,
  settingsChanged,
  syncSettings,
} from "./user";

export * from "./settings";
export { bootOwnRoutes, nativeOwnStore } from "./ownroutes";
export { saveTextFile, openExternal } from "./files";

import { validOwnRoute } from "../state/ownroutes";
import { wireDesktop } from "./files";
import { bootOwnRoutes } from "./ownroutes";
import { bootUserData } from "./user";

/**
 * Everything the platform needs before the app starts (desktop app: user data and own routes from
 * user.db, links and downloads through the Rust core).
 */
export async function bootPlatform(): Promise<void> {
  wireDesktop();
  await Promise.all([bootUserData(), bootOwnRoutes(validOwnRoute)]);
}
