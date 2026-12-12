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

import { bootUserData } from "./user";

/** Everything the platform needs before the app starts (desktop app: user data from user.db). */
export async function bootPlatform(): Promise<void> {
  await bootUserData();
}
