let timer: number | undefined;

/** Short status message (aria-live polite). */
export function showToast(msg: string, ms = 3500): void {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  window.clearTimeout(timer);
  timer = window.setTimeout(() => el.classList.remove("show"), ms);
}
