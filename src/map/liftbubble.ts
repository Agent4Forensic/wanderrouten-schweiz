/**
 * Info bubble of a lift, anchored in space (Jan 2026-12-13): a speech bubble beside the valley or top
 * station with a thin line to it – not a pop-up in the middle of the map. It follows the map (moving,
 * turning, tilting), always hangs at the station nearer to the centre of the view, stays upright for
 * the viewer, and can be dragged; the dragged place is kept per lift and station (localStorage).
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import { valleyTop, type LiftRecord, type LiftStation } from "../logic/lifts";
import { liftBubbleContent } from "../ui/lifts";
import { hiddenByRelief } from "./occlusion";

const STORE_KEY = "wr.liftBubble.v1";
/** default place of the bubble beside the station, screen px */
const OFFSET: [number, number] = [150, -110];
/** free edge kept between the bubble and the map border, px */
const MARGIN = 8;

/**
 * Screen point of the bubble's anchor (bottom centre) so that a bubble of `w`×`h` px lies inside a
 * map of `W`×`H` px (DECISIONS Nr. 114): a station near the top edge no longer pushes it out of view.
 * A map smaller than the bubble keeps its top and left edge visible (close button, name).
 */
export function fitBubble(
  x: number,
  y: number,
  w: number,
  h: number,
  W: number,
  H: number,
  m = MARGIN,
): [number, number] {
  const minX = w / 2 + m;
  const maxX = Math.max(minX, W - w / 2 - m);
  const minY = h + m;
  const maxY = Math.max(minY, H - m);
  return [Math.min(maxX, Math.max(minX, x)), Math.min(maxY, Math.max(minY, y))];
}

type Saved = Record<string, [number, number]>;

function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Saved) : {};
  } catch {
    return {};
  }
}

function save(key: string, at: maplibregl.LngLat): void {
  try {
    const all = loadSaved();
    all[key] = [Number(at.lng.toFixed(6)), Number(at.lat.toFixed(6))];
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the bubble still works, only not remembered */
  }
}

/** valley and top station (or first and last), each with its index in `r.st` */
export function anchorStations(r: LiftRecord): { s: LiftStation; i: number }[] {
  const vt = valleyTop(r);
  const pick = vt ? [vt.valley, vt.top] : [r.st[0], r.st[r.st.length - 1]];
  const out: { s: LiftStation; i: number }[] = [];
  for (const s of pick) {
    const i = r.st.indexOf(s);
    if (s && i >= 0 && !out.some((o) => o.i === i)) out.push({ s, i });
  }
  return out;
}

interface Open {
  close(): void;
}

let current: Open | null = null;

export function closeLiftBubble(): void {
  current?.close();
  current = null;
}

/** Open the bubble of lift `r`; `si` = clicked station (shown there first). */
export function openLiftBubble(map: MlMap, r: LiftRecord, si: number | null): void {
  closeLiftBubble();
  const anchors = anchorStations(r);
  if (!anchors.length) return;
  const saved = loadSaved();
  const keyOf = (i: number) => `${r.id}:${i}`;

  const container = map.getCanvasContainer();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "lift-bubble-lead");
  const halo = document.createElementNS("http://www.w3.org/2000/svg", "line");
  halo.setAttribute("class", "halo");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  dot.setAttribute("r", "4");
  svg.append(halo, line, dot);
  container.append(svg);

  const el = document.createElement("div");
  el.className = "lift-bubble";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Bergbahn");
  // clicks inside the bubble stay in the bubble (no map click below it); dragging still works
  for (const ev of ["click", "dblclick", "wheel"] as const)
    el.addEventListener(ev, (e) => e.stopPropagation());
  const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: "bottom" });

  let active = anchors.find((a) => a.i === si) ?? anchors[0];

  /** keep the anchor point inside the map with room for the whole bubble */
  const inside = (x: number, y: number): [number, number] =>
    fitBubble(
      x,
      y,
      el.offsetWidth || 250,
      el.offsetHeight || 160,
      // the canvas container has no height of its own: measure the map
      map.getContainer().clientWidth,
      map.getContainer().clientHeight,
    );

  const placeFor = (a: { s: LiftStation; i: number }): maplibregl.LngLat => {
    const sv = saved[keyOf(a.i)];
    if (sv) {
      // a remembered place still shows the whole bubble (the view may have changed since)
      const q = map.project(new maplibregl.LngLat(sv[0], sv[1]));
      return map.unproject(inside(q.x, q.y));
    }
    const p = map.project(a.s.c);
    const right = p.x + OFFSET[0] + 160 < container.clientWidth;
    return map.unproject(inside(p.x + (right ? OFFSET[0] : -OFFSET[0]), p.y + OFFSET[1]));
  };

  /** after the content grew (operating status loaded): pull the bubble back into view */
  let dragging = false;
  const refit = () => {
    if (dragging || !el.isConnected) return;
    const q = map.project(marker.getLngLat());
    const [x, y] = inside(q.x, q.y);
    if (Math.abs(x - q.x) < 1 && Math.abs(y - q.y) < 1) return;
    marker.setLngLat(map.unproject([x, y]));
    drawLead();
  };
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(refit) : null;

  const drawLead = () => {
    // the station behind a mountain: no lead line through the rock (DECISIONS Nr. 105)
    svg.style.display = hiddenByRelief(map, active.s.c) ? "none" : "";
    const s = map.project(active.s.c);
    const b = map.project(marker.getLngLat());
    for (const l of [halo, line]) {
      l.setAttribute("x1", String(s.x));
      l.setAttribute("y1", String(s.y));
      l.setAttribute("x2", String(b.x));
      l.setAttribute("y2", String(b.y));
    }
    dot.setAttribute("cx", String(s.x));
    dot.setAttribute("cy", String(s.y));
  };

  const show = (a: { s: LiftStation; i: number }) => {
    active = a;
    marker.setLngLat(placeFor(a));
    drawLead();
  };

  /** hang at the station nearer to the centre of the view (if both are known) */
  const choose = () => {
    if (anchors.length < 2) return;
    const c = map.project(map.getCenter());
    const d = (a: { s: LiftStation }) => {
      const p = map.project(a.s.c);
      return Math.hypot(p.x - c.x, p.y - c.y);
    };
    // a station in sight before one behind a mountain
    const d2 = (a: { s: LiftStation }) => d(a) + (hiddenByRelief(map, a.s.c) ? 1e6 : 0);
    const best = anchors.reduce((x, y) => (d2(y) < d2(x) ? y : x));
    if (best !== active) show(best);
  };

  const close = () => {
    ro?.disconnect();
    marker.remove();
    svg.remove();
    map.off("render", drawLead);
    map.off("moveend", choose);
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") closeLiftBubble();
  };

  el.append(liftBubbleContent(r, () => closeLiftBubble()));
  // added first at the station, then placed with its real size
  marker.setLngLat(active.s.c).addTo(map);
  marker.setLngLat(placeFor(active));
  ro?.observe(el);
  marker.on("dragstart", () => (dragging = true));
  marker.on("drag", drawLead);
  marker.on("dragend", () => {
    dragging = false;
    const at = marker.getLngLat();
    saved[keyOf(active.i)] = [at.lng, at.lat];
    save(keyOf(active.i), at);
  });
  map.on("render", drawLead);
  map.on("moveend", choose);
  document.addEventListener("keydown", onKey);
  drawLead();
  current = { close };
}
