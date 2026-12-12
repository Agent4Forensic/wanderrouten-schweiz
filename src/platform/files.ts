import { invoke, isTauri } from "./native";

/**
 * Files and links in the desktop app. WebViews ignore `<a download>` and `target="_blank"`: the
 * app saves through the system's save dialog and opens web links in the system browser (Rust
 * commands `save_text_file` / `open_external`, src-tauri/src/commands.rs).
 */

export type SaveResult = "saved" | "cancelled" | "started";

/**
 * Save text as a file. Browser: download via a temporary `<a download>` ("started"). Desktop app:
 * save dialog, then written by Rust ("saved" / "cancelled"); throws a German message on failure.
 */
export async function saveTextFile(
  filename: string,
  text: string,
  mime: string,
): Promise<SaveResult> {
  if (isTauri()) {
    const path = await invoke<string | null>("save_text_file", { name: filename, text });
    return path ? "saved" : "cancelled";
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "started";
}

/** Open a web link: desktop app → system browser; browser → new tab. */
export async function openExternal(url: string): Promise<void> {
  if (isTauri()) {
    await invoke("open_external", { url });
    return;
  }
  window.open(url, "_blank", "noopener");
}

/** true for links that leave the app (other origin, http/https) */
export function isExternalLink(a: HTMLAnchorElement, origin: string): boolean {
  const href = a.getAttribute("href");
  if (!href || href.startsWith("#") || a.hasAttribute("download")) return false;
  let u: URL;
  try {
    u = new URL(href, origin + "/");
  } catch {
    return false;
  }
  return (u.protocol === "https:" || u.protocol === "http:") && u.origin !== origin;
}

let wired = false;

/** Desktop app: route external links to the system browser and frontend errors into the app log. */
export function wireDesktop(): void {
  if (wired || !isTauri()) return;
  wired = true;
  document.addEventListener(
    "click",
    (e) => {
      if (e.defaultPrevented || e.button > 1) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || !isExternalLink(a, location.origin)) return;
      e.preventDefault();
      openExternal(a.href).catch((err: unknown) => console.warn("Link nicht geöffnet", err));
    },
    true,
  );
  // middle click opens "new windows" in a WebView too
  document.addEventListener(
    "auxclick",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (a instanceof HTMLAnchorElement && isExternalLink(a, location.origin)) e.preventDefault();
    },
    true,
  );

  // warnings and errors into the app log (WR_LOG), max. 200 per session
  let left = 200;
  const send = (level: "warn" | "error", args: unknown[]) => {
    if (left-- <= 0) return;
    const message = args
      .map((a) =>
        a instanceof Error
          ? `${a.message}${a.stack ? `\n${a.stack}` : ""}`
          : typeof a === "string"
            ? a
            : (() => {
                try {
                  return JSON.stringify(a);
                } catch {
                  return String(a);
                }
              })(),
      )
      .join(" ");
    invoke("frontend_log", { level, message }).catch(() => {});
  };
  for (const level of ["warn", "error"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      orig(...args);
      send(level, args);
    };
  }
  window.addEventListener("error", (e) => send("error", [e.message, `${e.filename}:${e.lineno}`]));
  window.addEventListener("unhandledrejection", (e) => send("error", ["Unbehandelt:", e.reason]));
}
