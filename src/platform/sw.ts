import { isTauri } from "./native";

/**
 * Web version only: register the service worker (public/sw.js) so app files and route data work
 * without a network after the first visit. Not in development (Vite serves changing files) and
 * not in the desktop app (everything is local there already).
 */
export function shouldRegisterSw(env: {
  prod: boolean;
  tauri: boolean;
  hasSw: boolean;
  secure: boolean;
}): boolean {
  return env.prod && !env.tauri && env.hasSw && env.secure;
}

export function registerServiceWorker(): void {
  const ok = shouldRegisterSw({
    prod: import.meta.env.PROD,
    tauri: isTauri(),
    hasSw: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    secure: typeof window !== "undefined" && window.isSecureContext,
  });
  if (!ok) return;
  // relative: works from any sub-path (base "./")
  void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}
