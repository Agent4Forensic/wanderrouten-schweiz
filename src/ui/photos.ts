/**
 * Photos in the detail ("Fotos am Weg") and in the map info windows (peak overlay, route POIs).
 * Every picture carries its attribution (author, licence, Commons link) right below it.
 * The images come from upload.wikimedia.org only when shown: in the browser as a normal image
 * (browser cache), in the desktop app through the Rust store (wrtile://, cache-first, wr-net).
 */
import type { Poi } from "../types";
import { isTauri, tileSchemeUrl } from "../platform/native";
import {
  attributionText,
  osmIdOf,
  provenanceText,
  thumbAt,
  type GalleryItem,
  type Photo,
  type PhotoIndex,
  type PhotoKind,
  type PhotoPlace,
} from "../logic/photos";
import { loadPhotos } from "../data/load";
import { escapeHtml } from "./format";

export const PHOTO_KIND_LABEL: Record<PhotoKind, string> = {
  peak: "Gipfel",
  hut: "Hütte",
  viewpoint: "Aussichtspunkt",
  waterfall: "Wasserfall",
  lake: "See",
};
const PHOTO_KINDS = new Set<string>(Object.keys(PHOTO_KIND_LABEL));

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/* ---------------------------------------------------------------- image loading */

const blobUrls = new Map<string, Promise<string>>();

/** Desktop: image bytes through the Rust store (cache-first), as a blob URL (CSP allows blob:). */
function desktopSrc(url: string): Promise<string> {
  let p = blobUrls.get(url);
  if (!p) {
    p = fetch(tileSchemeUrl(url)).then(async (r) => {
      if (!r.ok) throw new Error(`Bild ${r.status}`);
      return URL.createObjectURL(await r.blob());
    });
    p.catch(() => blobUrls.delete(url));
    blobUrls.set(url, p);
  }
  return p;
}

function setSrc(img: HTMLImageElement, url: string, onFail: () => void): void {
  img.addEventListener("error", onFail, { once: true });
  if (!isTauri()) {
    img.src = url;
    return;
  }
  desktopSrc(url).then((u) => (img.src = u), onFail);
}

/* ---------------------------------------------------------------- pieces */

function link(href: string | null, text: string): HTMLElement {
  if (!href || !/^https:\/\//.test(href)) {
    const s = document.createElement("span");
    s.textContent = text;
    return s;
  }
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = text;
  return a;
}

/** "Foto: Author, CC BY-SA 4.0, Wikimedia Commons" with links (file page, licence). */
export function attributionEl(p: Photo): HTMLElement {
  const el = document.createElement("span");
  el.className = "photo-attr";
  el.title = attributionText(p);
  el.append(
    "Foto: ",
    link(p.page, p.author ?? "Urheber unbekannt"),
    ", ",
    link(p.license_url, p.license),
    ", ",
    link(p.page, "Wikimedia Commons"),
  );
  return el;
}

/** Picture with attribution and provenance; `width` 500 (stored) or 250 (gallery). */
export function photoFigure(place: PhotoPlace, width: 250 | 500, stored = 500): HTMLElement {
  const p = place.photo;
  const fig = document.createElement("figure");
  fig.className = "photo-fig";
  const frame = document.createElement("div");
  frame.className = "photo-frame";
  if (p.w && p.h) frame.style.aspectRatio = `${p.w} / ${p.h}`;
  // wide panoramas are cropped in the gallery: the small thumbnail would be too low
  const wide = !!(p.w && p.h && p.w / p.h > 1.6);
  const img = document.createElement("img");
  img.alt = `Foto: ${place.name ?? PHOTO_KIND_LABEL[place.kind]}`;
  img.loading = "lazy";
  img.decoding = "async";
  setSrc(img, width === stored || wide ? p.thumb : thumbAt(p.thumb, stored, width), () => {
    frame.classList.add("is-failed");
    frame.textContent = "Foto nicht geladen (offline?)";
  });
  frame.append(img);
  const cap = document.createElement("figcaption");
  const prov = document.createElement("span");
  prov.className = "photo-prov";
  prov.textContent = provenanceText(p, place);
  cap.append(attributionEl(p), prov);
  fig.append(frame, cap);
  return fig;
}

export function noPhotoEl(kind: PhotoKind = "peak"): HTMLElement {
  const p = document.createElement("p");
  p.className = "photo-none";
  p.textContent = "Kein freies Foto gefunden.";
  p.title =
    kind === "peak"
      ? "Gesucht: Wikidata-Bild des Gipfels; an den Routen zusätzlich Commons-Fotos bis 300 m mit dem Namen im Titel oder in der Kategorie."
      : "Gesucht: Wikidata-Bild des Orts und Commons-Fotos bis 300 m mit dem Namen im Titel oder in der Kategorie.";
  return p;
}

/* ---------------------------------------------------------------- detail gallery */

export interface GalleryHandlers {
  /** show the place on the map (fly there, marker, info window) */
  onShow(place: PhotoPlace): void;
  /** highlight on hover/focus (null clears) */
  onHighlight?(place: PhotoPlace | null): void;
}

/** "Fotos am Weg": small pictures of the places along the route in walking order. */
export function renderPhotoGallery(items: GalleryItem[], h: GalleryHandlers): HTMLElement {
  const sec = document.createElement("section");
  sec.className = "detail-section photos";
  sec.setAttribute("aria-labelledby", "photos-title");
  sec.innerHTML = `<h3 class="section-title" id="photos-title">Fotos am Weg <span class="count">${items.length}</span></h3>
    <p class="section-hint">${
      items.length
        ? "Freie Fotos von Wikimedia Commons: das Wikidata-Bild des Orts oder ein Foto, das höchstens 300 m entfernt aufgenommen wurde und den Ort im Namen trägt. Auswahl zeigt den Ort auf der Karte."
        : "Kein freies Foto gefunden – weder ein Wikidata-Bild der Gipfel, Hütten, Seen und Aussichtspunkte am Weg noch ein passend benanntes Commons-Foto bis 300 m."
    }</p>`;
  if (!items.length) return sec;
  const ul = document.createElement("ul");
  ul.className = "photo-grid";
  items.forEach(({ place, km }, i) => {
    const li = document.createElement("li");
    li.className = "photo-item";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "photo-btn";
    btn.dataset.i = String(i);
    const fig = photoFigure(place, 250);
    const frame = fig.querySelector(".photo-frame")!;
    const label = document.createElement("span");
    label.className = "photo-label";
    label.innerHTML = `<span class="photo-name">${escapeHtml(place.name ?? PHOTO_KIND_LABEL[place.kind])}</span>
      <span class="photo-meta">${escapeHtml(PHOTO_KIND_LABEL[place.kind])}${place.ele ? ` · ${nf0.format(place.ele)} m` : ""} · km ${nf1.format(km)}</span>`;
    btn.setAttribute(
      "aria-label",
      `${place.name ?? PHOTO_KIND_LABEL[place.kind]} auf der Karte zeigen`,
    );
    btn.append(frame, label);
    // the caption (attribution) stays visible under the button, with working links
    li.append(btn, fig.querySelector("figcaption")!);
    ul.append(li);
  });
  sec.append(ul);
  const at = (t: EventTarget | null) => {
    const b = (t as HTMLElement | null)?.closest?.<HTMLElement>(".photo-btn");
    return b ? items[Number(b.dataset.i)]?.place : undefined;
  };
  sec.addEventListener("click", (e) => {
    const p = at(e.target);
    if (p) h.onShow(p);
  });
  sec.addEventListener("pointerover", (e) => h.onHighlight?.(at(e.target) ?? null));
  sec.addEventListener("focusin", (e) => h.onHighlight?.(at(e.target) ?? null));
  sec.addEventListener("pointerleave", () => h.onHighlight?.(null));
  return sec;
}

/* ---------------------------------------------------------------- map info windows */

export interface OverlayInfo {
  kind: PhotoKind;
  name: string | null;
  ele: number | null;
  place: PhotoPlace | null;
  /** "Hinspringen und umschauen" (peaks only) */
  onLookAround?: () => void;
}

/** Light overlay: best photo (or "Kein freies Foto gefunden"), name, height, author, licence. */
export function photoOverlayContent(o: OverlayInfo): HTMLElement {
  const root = document.createElement("div");
  root.className = "photo-pop";
  root.append(o.place ? photoFigure(o.place, 500) : noPhotoEl(o.kind));
  const kind = document.createElement("p");
  kind.className = "poi-popup-kind";
  kind.textContent = PHOTO_KIND_LABEL[o.kind];
  const name = document.createElement("p");
  name.className = "poi-popup-name";
  name.textContent = o.name ?? PHOTO_KIND_LABEL[o.kind];
  root.append(kind, name);
  const ele = o.ele ?? o.place?.ele ?? null;
  if (ele != null) {
    const meta = document.createElement("p");
    meta.className = "poi-popup-meta";
    meta.textContent = `${nf0.format(ele)} m ü. M.`;
    root.append(meta);
  }
  if (o.onLookAround) root.append(lookButton(o.onLookAround));
  return root;
}

function lookButton(onClick: () => void): HTMLElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn photo-look";
  b.textContent = "Hinspringen und umschauen";
  b.title = "3D-Kamera auf den Gipfel, einmal langsam rundum; Taste oder Klick beendet";
  b.addEventListener("click", onClick);
  return b;
}

/**
 * Route POI info window (map/layers.ts): add the photo of a peak, hut, viewpoint or waterfall,
 * or "Kein freies Foto gefunden"; peaks also get "Hinspringen und umschauen".
 */
export function appendPoiPhoto(
  root: HTMLElement,
  poi: Poi,
  onLookAround: (place: {
    lon: number;
    lat: number;
    ele: number | null;
    name: string | null;
  }) => void,
): void {
  if (!PHOTO_KINDS.has(poi.kind)) return;
  const id = osmIdOf(poi.osm);
  void loadPhotos().then((ix: PhotoIndex | null) => {
    if (!root.isConnected && !root.parentElement) return;
    const place = ix && id ? (ix.byId.get(id) ?? null) : null;
    const slot = document.createElement("div");
    slot.className = "poi-popup-photo";
    slot.append(place ? photoFigure(place, 500) : noPhotoEl(poi.kind as PhotoKind));
    root.prepend(slot);
    if (poi.kind === "peak") {
      const ele = Number.parseFloat(poi.tags.ele ?? "");
      root.append(
        lookButton(() =>
          onLookAround({
            lon: poi.lon,
            lat: poi.lat,
            ele: Number.isFinite(ele) ? ele : (place?.ele ?? null),
            name: poi.name,
          }),
        ),
      );
    }
  });
}
