/** Lower-case, strip diacritics ("Zürich" → "zurich"). */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
