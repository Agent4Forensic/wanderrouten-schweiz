"""Official Swiss hiking trail network (swisstopo swissTLM3D Wanderwege) as hard reference data.

Used for three things (DECISIONS.md 64):

* **Matching:** which share of a route's walked line lies on the signposted network (≤ ``MATCH_TOL_M``,
  sampled every ``SAMPLE_M``), which stretches do not, and how many km are Wanderweg /
  Bergwanderweg / Alpinwanderweg.
* **Routing preference:** OSM ways that run on the official network get a strong cost bonus in the
  routing fallback (``route_graph.py``), see ``official_edge_flags``.
* **Artifact detection:** long straight legs, back-and-forth spikes and dense zigzags that are not
  backed by the official network (``detect_artifacts``).

Data: STAC collection ``ch.swisstopo.swisstlm3d-wanderwege`` (OGD, © swisstopo), GeoPackage in LV95.
Download once (SHA-256 from the STAC asset checked), converted once to a compact cache
``pipeline/cache/tlm/network_<sha>_v<N>.pkl.gz`` (not versioned). Distances are computed in LV95
(metres, planar; error < 0.1 % in Switzerland); WGS84 track points are projected with pyproj.
"""

from __future__ import annotations

import gzip
import hashlib
import itertools
import json
import math
import os
import pickle
import sqlite3
import struct
import time
import zipfile
from array import array
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, USER_AGENT
from .geo import Coord

STAC_ITEMS = (
    "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisstlm3d-wanderwege/items"
)
COLLECTION_URL = (
    "https://data.geo.admin.ch/browser/index.html#/collections/ch.swisstopo.swisstlm3d-wanderwege"
)
LICENCE_URL = "https://www.swisstopo.admin.ch/ogd-conditions"
ATTRIBUTION = "© swisstopo"
TLM_DIR = CACHE / "tlm"
NETWORK_FORMAT = 1  # bump when the converted cache layout changes

MATCH_TOL_M = 15.0  # sample counts as "on the official network" (TLM ~1–3 m, OSM ~5–10 m)
ROUTE_TOL_M = 10.0  # OSM edge counts as official network in the router
SAMPLE_M = 10.0
MIN_OFF_RUN_M = 50.0  # shorter off-network runs (junctions, station forecourts) are not listed
MERGE_ON_M = 30.0  # off runs separated by less than this on-network are merged
MATCH_ALGO = 1  # bump when matching rules change (invalidates the per-route cache)

CATEGORIES = {"Wanderweg": 0, "Bergwanderweg": 1, "Alpinwanderweg": 2}
CAT_KEYS = ("wanderweg", "bergwanderweg", "alpinwanderweg")

COARSE_M = 1000.0
FINE_M = 25.0

_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)


def to_lv95(coords: Sequence[Coord]) -> list[tuple[float, float]]:
    if not coords:
        return []
    xs, ys = _TO_LV95.transform([c[0] for c in coords], [c[1] for c in coords])
    return list(zip(xs, ys, strict=True))


# ---------------------------------------------------------------- download + conversion


def _log(msg: str) -> None:
    print(msg, flush=True)


def fetch(tlm_dir: Path = TLM_DIR) -> dict:
    """Make sure the GeoPackage is local. Returns the source metadata (URL, SHA-256, dates)."""
    meta_path = tlm_dir / "source.json"
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if (tlm_dir / meta["gpkg"]).exists() or _converted_path(meta, tlm_dir).exists():
            return meta
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise FileNotFoundError("swissTLM3D Wanderwege fehlt und WANDER_OFFLINE=1")
    import requests

    tlm_dir.mkdir(parents=True, exist_ok=True)
    resp = requests.get(STAC_ITEMS, headers={"User-Agent": USER_AGENT}, timeout=60)
    resp.raise_for_status()
    item = resp.json()["features"][0]
    name, asset = next(
        (k, a) for k, a in item["assets"].items() if a["type"] == "application/x.geopackage+zip"
    )
    mh = asset["checksum:multihash"].lower()
    if not mh.startswith("1220"):
        raise ValueError(f"unerwarteter Multihash {mh}")
    sha = mh[4:]
    zpath = tlm_dir / name
    if not zpath.exists() or _sha256(zpath) != sha:
        _log(f"  swissTLM3D Wanderwege laden: {asset['href']}")
        part = zpath.with_suffix(zpath.suffix + ".part")
        with requests.get(
            asset["href"], headers={"User-Agent": USER_AGENT}, stream=True, timeout=120
        ) as r:
            r.raise_for_status()
            with part.open("wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
        if _sha256(part) != sha:
            part.unlink()
            raise ValueError("SHA-256 der swissTLM3D-Datei stimmt nicht")
        part.rename(zpath)
    raw = tlm_dir / "raw"
    with zipfile.ZipFile(zpath) as z:
        gpkg = next(n for n in z.namelist() if n.endswith(".gpkg") and "/" not in n)
        z.extract(gpkg, raw)
    meta = {
        "collection": "ch.swisstopo.swisstlm3d-wanderwege",
        "item": item["id"],
        "item_datetime": item["properties"].get("datetime"),
        "updated": asset.get("updated") or item["properties"].get("updated"),
        "url": asset["href"],
        "sha256": sha,
        "gpkg": f"raw/{gpkg}",
        "licence": LICENCE_URL,
        "attribution": ATTRIBUTION,
        "retrieved": time.strftime("%Y-%m-%d"),
    }
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


_ENV_BYTES = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}


def parse_gpkg_lines(blob: bytes) -> list[list[tuple[float, float]]]:
    """GeoPackage geometry blob (LineString / MultiLineString, 2D/Z/M) → list of 2D lines."""
    if blob[:2] != b"GP":
        raise ValueError("kein GeoPackage-Geometrieblob")
    flags = blob[3]
    off = 8 + _ENV_BYTES[(flags >> 1) & 0x07]
    return _parse_wkb(blob, off)[0]


def _parse_wkb(b: bytes, off: int) -> tuple[list[list[tuple[float, float]]], int]:
    bo = "<" if b[off] == 1 else ">"
    (typ,) = struct.unpack_from(bo + "I", b, off + 1)
    off += 5
    has_z = bool(typ & 0x80000000)
    has_m = bool(typ & 0x40000000)
    typ &= 0x0FFFFFFF
    if typ > 1000:
        has_z = has_z or typ // 1000 in (1, 3)
        has_m = has_m or typ // 1000 in (2, 3)
        typ %= 1000
    if typ & 0x20000000:  # EWKB SRID flag (not used by GeoPackage, kept for robustness)
        off += 4
    dim = 2 + has_z + has_m
    if typ == 2:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        vals = struct.unpack_from(bo + "d" * (n * dim), b, off)
        off += 8 * n * dim
        return [[(vals[i], vals[i + 1]) for i in range(0, n * dim, dim)]], off
    if typ == 5:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        out = []
        for _ in range(n):
            lines, off = _parse_wkb(b, off)
            out += lines
        return out, off
    raise ValueError(f"Geometrietyp {typ} nicht unterstützt")


def _converted_path(meta: dict, tlm_dir: Path = TLM_DIR) -> Path:
    return tlm_dir / f"network_{meta['sha256'][:12]}_v{NETWORK_FORMAT}.pkl.gz"


def convert(meta: dict, tlm_dir: Path = TLM_DIR) -> dict:
    """GeoPackage → compact arrays: LV95 coordinates in decimetres, one category byte per line."""
    con = sqlite3.connect(f"file:{tlm_dir / meta['gpkg']}?mode=ro", uri=True)
    table, col = con.execute("select table_name, column_name from gpkg_geometry_columns").fetchone()
    xy = array("i")
    offsets = array("I", [0])
    cats = bytearray()
    skipped = 0
    for blob, cat in con.execute(f'select "{col}", wanderwege from "{table}"'):
        if blob is None or cat not in CATEGORIES:
            skipped += 1
            continue
        for line in parse_gpkg_lines(blob):
            if len(line) < 2:
                continue
            for x, y in line:
                xy.append(round(x * 10))
                xy.append(round(y * 10))
            offsets.append(len(xy) // 2)
            cats.append(CATEGORIES[cat])
    con.close()
    return {"meta": meta, "xy": xy, "offsets": offsets, "cats": bytes(cats), "skipped": skipped}


def load_network(tlm_dir: Path = TLM_DIR) -> TrailNetwork:
    meta = fetch(tlm_dir)
    path = _converted_path(meta, tlm_dir)
    t0 = time.time()
    if path.exists():
        with gzip.open(path, "rb") as f:
            data = pickle.load(f)
        _log(f"  Wanderwegnetz (swissTLM3D) aus Cache: {path.name} ({time.time() - t0:.1f}s)")
    else:
        data = convert(meta, tlm_dir)
        with gzip.open(path, "wb", compresslevel=5) as f:
            pickle.dump(data, f, protocol=pickle.HIGHEST_PROTOCOL)
        _log(
            f"  Wanderwegnetz (swissTLM3D) umgewandelt: {len(data['cats'])} Linien "
            f"({time.time() - t0:.0f}s) → {path.name}"
        )
    return TrailNetwork(data["xy"], data["offsets"], data["cats"], data["meta"])


# ---------------------------------------------------------------- spatial index


class TrailNetwork:
    """Lines in LV95 decimetres with a lazy two-level grid (1 km coarse → 25 m fine cells)."""

    def __init__(self, xy: Sequence[int], offsets: Sequence[int], cats: bytes, meta: dict) -> None:
        self.xy = xy
        self.offsets = offsets
        self.cats = cats
        self.meta = meta
        self.version = (
            f"{meta.get('item', '?')}|{meta.get('sha256', '')[:16]}|{meta.get('updated')}"
        )
        self._coarse: dict[tuple[int, int], list[int]] = {}
        self._fine: dict[tuple[int, int], list[tuple[int, int]]] = {}
        self._built: set[tuple[int, int]] = set()
        k = COARSE_M * 10
        for li in range(len(cats)):
            a, b = offsets[li], offsets[li + 1]
            xs = xy[2 * a : 2 * b : 2]
            ys = xy[2 * a + 1 : 2 * b : 2]
            for cx in range(int(min(xs) // k), int(max(xs) // k) + 1):
                for cy in range(int(min(ys) // k), int(max(ys) // k) + 1):
                    self._coarse.setdefault((cx, cy), []).append(li)

    @classmethod
    def from_lines(
        cls, lines: Iterable[tuple[Sequence[tuple[float, float]], str]], meta: dict | None = None
    ) -> TrailNetwork:
        """Build from LV95 lines (metres) with a category name – for tests."""
        xy, offsets, cats = array("i"), array("I", [0]), bytearray()
        for line, cat in lines:
            for x, y in line:
                xy += array("i", [round(x * 10), round(y * 10)])
            offsets.append(len(xy) // 2)
            cats.append(CATEGORIES[cat])
        return cls(xy, offsets, bytes(cats), meta or {"item": "test", "sha256": "0" * 16})

    def _build_coarse(self, cell: tuple[int, int]) -> None:
        self._built.add(cell)
        f = FINE_M * 10
        x0, y0 = cell[0] * COARSE_M * 10, cell[1] * COARSE_M * 10
        x1, y1 = x0 + COARSE_M * 10, y0 + COARSE_M * 10
        xy = self.xy
        for li in self._coarse.get(cell, ()):
            for vi in range(self.offsets[li], self.offsets[li + 1] - 1):
                ax, ay, bx, by = xy[2 * vi], xy[2 * vi + 1], xy[2 * vi + 2], xy[2 * vi + 3]
                lox, hix = min(ax, bx), max(ax, bx)
                loy, hiy = min(ay, by), max(ay, by)
                if hix < x0 or lox >= x1 or hiy < y0 or loy >= y1:
                    continue
                # fine cells of this segment's bbox, clipped to the coarse cell
                for fx in range(int(max(lox, x0) // f), int(min(hix, x1 - 1) // f) + 1):
                    for fy in range(int(max(loy, y0) // f), int(min(hiy, y1 - 1) // f) + 1):
                        self._fine.setdefault((fx, fy), []).append((li, vi))

    def _fine_cell(self, fx: int, fy: int) -> list[tuple[int, int]]:
        ratio = COARSE_M / FINE_M
        cc = (int(fx // ratio), int(fy // ratio))
        if cc not in self._built:
            self._build_coarse(cc)
        return self._fine.get((fx, fy), [])

    def nearest(self, x: float, y: float, tol: float) -> tuple[float, int] | None:
        """(distance m, line index) of the nearest network line within ``tol`` metres of the LV95
        point, else None."""
        px, py = x * 10, y * 10
        f = FINE_M * 10
        fx, fy = int(px // f), int(py // f)
        r = max(1, math.ceil(tol / FINE_M))
        best_d2 = (tol * 10) ** 2
        best = None
        seen: set[tuple[int, int]] = set()
        xy = self.xy
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                for li, vi in self._fine_cell(fx + dx, fy + dy):
                    if (li, vi) in seen:
                        continue
                    seen.add((li, vi))
                    ax, ay, bx, by = xy[2 * vi], xy[2 * vi + 1], xy[2 * vi + 2], xy[2 * vi + 3]
                    d2 = _seg_d2(px, py, ax, ay, bx, by)
                    if d2 <= best_d2:
                        best_d2, best = d2, li
        if best is None:
            return None
        return math.sqrt(best_d2) / 10, best

    def category(self, li: int) -> str:
        return CAT_KEYS[self.cats[li]]


def _seg_d2(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
    qx, qy = ax + t * dx - px, ay + t * dy - py
    return qx * qx + qy * qy


# ---------------------------------------------------------------- matching


@dataclass
class Sample:
    x: float
    y: float
    km: float  # position along the walked track (gaps between segments not counted)
    step: float  # metres of track this sample stands for


def sample_segments(
    segments_lv95: Sequence[Sequence[tuple[float, float]]], step: float = SAMPLE_M
) -> list[Sample]:
    """Points every ``step`` metres along each segment (LV95 metres), each standing for the track
    length around it (sum of ``Sample.step`` = track length)."""
    out: list[Sample] = []
    cum = 0.0
    for seg in segments_lv95:
        pts = [p for i, p in enumerate(seg) if i == 0 or p != seg[i - 1]]
        if len(pts) < 2:
            continue
        seg_len = sum(math.dist(a, b) for a, b in itertools.pairwise(pts))
        n = max(1, round(seg_len / step))
        st = seg_len / n
        targets = [k * st for k in range(n + 1)]
        ti, run = 0, 0.0
        for a, b in itertools.pairwise(pts):
            L = math.dist(a, b)
            while ti < len(targets) and targets[ti] <= run + L + 1e-6:
                t = 0.0 if L == 0 else (targets[ti] - run) / L
                w = st if 0 < ti < n else st / 2
                out.append(
                    Sample(
                        a[0] + t * (b[0] - a[0]),
                        a[1] + t * (b[1] - a[1]),
                        (cum + targets[ti]) / 1000,
                        w,
                    )
                )
                ti += 1
            run += L
        cum += seg_len
    return out


@dataclass
class TrailMatch:
    share: float | None  # None: (almost) nothing of the track lies inside the data coverage
    off_km: list[list[float]]
    categories: dict[str, float]
    length_km: float
    outside_km: float = 0.0  # outside Switzerland and off the network: no reference data
    on_flags: list[bool] = field(default_factory=list, repr=False)

    def as_json(self) -> dict:
        return {
            "share": self.share,
            "off_km": self.off_km,
            "categories": self.categories,
            "outside_km": self.outside_km,
        }

    @property
    def off_total_km(self) -> float:
        return round(sum(b - a for a, b in self.off_km), 2)


def off_runs(
    samples: Sequence[Sample],
    on: Sequence[bool],
    min_run_m: float = MIN_OFF_RUN_M,
    merge_m: float = MERGE_ON_M,
) -> list[list[float]]:
    """Off-network stretches as [from_km, to_km], short on-network interruptions merged."""
    runs: list[list[float]] = []
    i, n = 0, len(samples)
    while i < n:
        if on[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and not on[j + 1]:
            j += 1
        a = samples[i].km - samples[i].step / 2000
        b = samples[j].km + samples[j].step / 2000
        if runs and a - runs[-1][1] < merge_m / 1000:
            runs[-1][1] = b
        else:
            runs.append([a, b])
        i = j + 1
    total = samples[-1].km if samples else 0.0
    return [
        [round(max(0.0, a), 2), round(min(total, b), 2)]
        for a, b in runs
        if (b - a) * 1000 >= min_run_m
    ]


_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)


def match_track(
    segments_wgs: Sequence[Sequence[Coord]],
    net: TrailNetwork,
    tol: float = MATCH_TOL_M,
    inside: Callable[[Coord], bool] | None = None,
) -> TrailMatch:
    """Share of the walked line on the official network. ``inside(lon, lat)``: True inside the data
    coverage (Switzerland); off-network samples outside it count as "no reference data" and are
    left out of the share (swissTLM3D ends at the border)."""
    segs = [to_lv95(s) for s in segments_wgs]
    samples = sample_segments(segs)
    on: list[bool] = []
    cats = dict.fromkeys(CAT_KEYS, 0.0)
    on_m = total_m = outside_m = 0.0
    for s in samples:
        hit = net.nearest(s.x, s.y, tol)
        total_m += s.step
        if hit is not None:
            on.append(True)
            on_m += s.step
            cats[net.category(hit[1])] += s.step
            continue
        if inside is not None and not inside(_TO_WGS.transform(s.x, s.y)):
            outside_m += s.step
            on.append(True)  # not listed as an off-network stretch: no data to compare with
            continue
        on.append(False)
    covered = total_m - outside_m
    share = round(on_m / covered, 3) if covered >= 100 else None
    return TrailMatch(
        share=share,
        off_km=off_runs(samples, on),
        categories={k: round(v / 1000, 2) for k, v in cats.items()},
        length_km=round(total_m / 1000, 2),
        outside_km=round(outside_m / 1000, 2),
        on_flags=on,
    )


def check_text(share: float | None, length_km: float, outside_km: float) -> str | None:
    if share is None or share >= 0.9:
        return None
    off = (length_km - outside_km) * (1 - share)
    return (
        f"{off:.1f} km nicht auf signalisiertem Wanderweg (swissTLM3D) – Verlauf vor Ort prüfen"
    ).replace(".", ",", 1)


def source_entry(net: TrailNetwork) -> dict:
    m = net.meta
    return {
        "field": "trail_network",
        "url": m.get("url") or COLLECTION_URL,
        "retrieved": (m.get("retrieved") or "")[:10],
        "note": (
            f"Abgleich mit dem offiziellen Wanderwegnetz swissTLM3D Wanderwege "
            f"({ATTRIBUTION}, OGD; Stand {(m.get('updated') or '')[:10]}): Track alle "
            f"{SAMPLE_M:.0f} m abgetastet, ≤ {MATCH_TOL_M:.0f} m vom Netz gilt als auf dem "
            "Wanderweg"
        ),
    }


# ---------------------------------------------------------------- artifact detection

JUMP_M = 150.0  # a straight leg this long ...
JUMP_OFF_SHARE = 0.5  # ... with at least this share of it off the official network
SPIKE_COS = -0.95  # reversal (> ~162°)
SPIKE_LEG_M = 40.0
ZIGZAG_WINDOW_M = 200.0
ZIGZAG_TURNS = 6  # ≥ this many > 60° turns within the window …
ZIGZAG_OFF_SHARE = 0.5  # … in a stretch mostly off the official network


@dataclass
class Artifacts:
    jumps: list[tuple[float, float]] = field(default_factory=list)  # (km, length m)
    spikes: list[float] = field(default_factory=list)  # km of the apex
    zigzags: list[float] = field(default_factory=list)  # km of the window start

    @property
    def any(self) -> bool:
        return bool(self.jumps or self.spikes or self.zigzags)

    def summary(self) -> str:
        parts = []
        if self.jumps:
            parts.append(
                f"{len(self.jumps)} gerade Sprünge ≥ {JUMP_M:.0f} m abseits des Netzes "
                f"(längster {max(m for _, m in self.jumps):.0f} m)"
            )
        if self.spikes:
            parts.append(f"{len(self.spikes)} Hin-und-her-Spitzen abseits des Netzes")
        if self.zigzags:
            parts.append(f"{len(self.zigzags)} Zickzack-Abschnitte abseits des Netzes")
        return "; ".join(parts)


def _on(net: TrailNetwork, x: float, y: float, tol: float = MATCH_TOL_M) -> bool:
    return net.nearest(x, y, tol) is not None


def detect_artifacts(
    segments_wgs: Sequence[Sequence[Coord]],
    net: TrailNetwork,
    on_way: Callable[[float, float], bool] | None = None,
) -> Artifacts:
    """Shapes that real trails do not have, unless the official network backs them:

    * **jump:** a single straight leg ≥ ``JUMP_M`` whose 10 m samples lie mostly off the official
      network (and, if ``on_way`` is given, off every OSM way) – typical of a drawn connector;
    * **spike:** the line turns back by > ~162° with both legs ≥ ``SPIKE_LEG_M`` and the apex is off
      the network (a summit spur on a real trail is on the network and does not count);
    * **zigzag:** ≥ ``ZIGZAG_TURNS`` turns > 60° within ``ZIGZAG_WINDOW_M`` while most of that
      stretch is off the network (real switchbacks are part of the network).
    """
    art = Artifacts()
    cum = 0.0
    for seg in segments_wgs:
        raw = to_lv95(seg)
        pts = [p for i, p in enumerate(raw) if i == 0 or p != raw[i - 1]]
        if len(pts) < 2:
            continue
        kms = [cum]
        for a, b in itertools.pairwise(pts):
            kms.append(kms[-1] + math.dist(a, b))
        # jumps
        for i, (a, b) in enumerate(itertools.pairwise(pts)):
            L = math.dist(a, b)
            if L < JUMP_M:
                continue
            n = max(2, int(L // SAMPLE_M))
            off = 0
            for k in range(1, n):
                t = k / n
                x, y = a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])
                if not _on(net, x, y) and (on_way is None or not on_way(x, y)):
                    off += 1
            if off / (n - 1) >= JUMP_OFF_SHARE:
                art.jumps.append((round(kms[i] / 1000, 2), round(L)))
        # spikes and turn density on legs
        turns: list[float] = []
        for i in range(1, len(pts) - 1):
            a, b, c = pts[i - 1], pts[i], pts[i + 1]
            v1 = (b[0] - a[0], b[1] - a[1])
            v2 = (c[0] - b[0], c[1] - b[1])
            n1, n2 = math.hypot(*v1), math.hypot(*v2)
            if n1 == 0 or n2 == 0:
                continue
            cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)
            if cos < SPIKE_COS and n1 >= SPIKE_LEG_M and n2 >= SPIKE_LEG_M and not _on(net, *b):
                art.spikes.append(round(kms[i] / 1000, 2))
            if cos < 0.5:
                turns.append(kms[i])
        j = 0
        last = -1e9
        for i in range(len(turns)):
            while turns[i] - turns[j] > ZIGZAG_WINDOW_M:
                j += 1
            if i - j + 1 >= ZIGZAG_TURNS and turns[j] > last:
                lo, hi = turns[j], turns[i]
                probe = [k for k in range(len(pts)) if lo <= kms[k] <= hi]
                offs = sum(1 for k in probe if not _on(net, *pts[k]))
                if probe and offs / len(probe) >= ZIGZAG_OFF_SHARE:
                    art.zigzags.append(round(lo / 1000, 2))
                    last = hi
        cum = kms[-1]
    return art


# ---------------------------------------------------------------- routing support


EDGE_ALGO = 1


def official_edge_flags(
    ways: Iterable, net: TrailNetwork, tol: float = ROUTE_TOL_M
) -> dict[int, bytes]:
    """Per OSM way one byte per edge: 1 if ≥ 80 % of the edge's 10 m samples (both ends included)
    lie within ``tol`` of the official network, else 0."""
    out: dict[int, bytes] = {}
    for w in ways:
        pts = to_lv95(w.coords)
        flags = bytearray()
        for a, b in itertools.pairwise(pts):
            n = max(1, int(math.dist(a, b) // SAMPLE_M))
            allowed = (n + 1) - math.ceil(0.8 * (n + 1))  # misses tolerated
            miss = 0
            for k in range(n + 1):
                if not _on(net, a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, tol):
                    miss += 1
                    if miss > allowed:
                        break
            flags.append(1 if miss <= allowed else 0)
        out[w.id] = bytes(flags)
    return out


def cached_edge_flags(
    ways: dict, net: TrailNetwork, extract_key: str, tlm_dir: Path = TLM_DIR
) -> dict[int, bytes]:
    """official_edge_flags for the routing graph, cached per (OSM extract, way set, network)."""
    ids = hashlib.sha256(",".join(map(str, sorted(ways))).encode()).hexdigest()[:16]
    key = ResultCache.key("edges", extract_key, ids, net.version, EDGE_ALGO, ROUTE_TOL_M)
    path = tlm_dir / f"edgeflags_{key}.pkl.gz"
    if path.exists():
        with gzip.open(path, "rb") as f:
            flags = pickle.load(f)
        _log(f"  Wegnetz-Abgleich OSM ↔ swissTLM3D aus Cache ({len(flags)} Wege)")
        return flags
    t0 = time.time()
    flags = official_edge_flags(ways.values(), net)
    tlm_dir.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wb") as f:
        pickle.dump(flags, f, protocol=pickle.HIGHEST_PROTOCOL)
    on = sum(sum(v) for v in flags.values())
    total = sum(len(v) for v in flags.values())
    _log(
        f"  Wegnetz-Abgleich OSM ↔ swissTLM3D: {on}/{total} Kanten auf dem offiziellen Netz "
        f"({time.time() - t0:.0f}s) → {path.name}"
    )
    return flags


# ---------------------------------------------------------------- per-route result cache


class ResultCache:
    """Small keyed JSON cache (gzip) for per-route results: key = hash of the inputs."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.data: dict[str, object] = {}
        self.hits = self.misses = 0
        self._dirty = False
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as f:
                self.data = json.load(f)

    @staticmethod
    def key(*parts: object) -> str:
        raw = json.dumps(parts, sort_keys=True, separators=(",", ":"), default=str)
        return hashlib.sha256(raw.encode()).hexdigest()[:24]

    def get(self, key: str):
        if key in self.data:
            self.hits += 1
            return self.data[key]
        self.misses += 1
        return None

    def put(self, key: str, value: object) -> None:
        self.data[key] = value
        self._dirty = True

    def save(self, keep: set[str] | None = None) -> None:
        if keep is not None:
            stale = set(self.data) - keep
            for k in stale:
                del self.data[k]
            self._dirty = self._dirty or bool(stale)
        if not self._dirty:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with gzip.open(self.path, "wt", encoding="utf-8") as f:
            json.dump(self.data, f, separators=(",", ":"))
        self._dirty = False


# ---------------------------------------------------------------- build step

RESULT_CACHE = TLM_DIR / "match_results.json.gz"


def _segments(feature: dict) -> list[list[Coord]]:
    g = feature["geometry"]
    segs = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
    return [[(c[0], c[1]) for c in s] for s in segs]


def _inside_ch(p: Coord) -> bool:
    from .cantons import canton_at

    return canton_at(p) is not None


def annotate(
    routes: list[dict],
    features: dict[str, dict],
    net: TrailNetwork,
    cache: ResultCache | None = None,
) -> dict[str, dict]:
    """Set ``trail_network`` on every route (None without track), add the source and – below 90 %
    – a check to the track detail. Results are cached per track geometry + network version +
    algorithm version. Returns per route the artifacts found (for the report)."""
    cache = cache or ResultCache(RESULT_CACHE)
    found: dict[str, dict] = {}
    keep: set[str] = set()
    for r in routes:
        f = features.get(r["id"])
        if f is None or not r.get("track"):
            r["trail_network"] = None
            continue
        segs = _segments(f)
        geom_hash = hashlib.sha256(
            json.dumps([[[round(x, 6), round(y, 6)] for x, y in s] for s in segs]).encode()
        ).hexdigest()
        key = ResultCache.key("match", geom_hash, net.version, MATCH_ALGO, MATCH_TOL_M, SAMPLE_M)
        keep.add(key)
        res = cache.get(key)
        if res is None:
            m = match_track(segs, net, inside=_inside_ch)
            a = detect_artifacts(segs, net)
            res = {
                "tn": m.as_json(),
                "length_km": m.length_km,
                "artifacts": {
                    "jumps": a.jumps,
                    "spikes": a.spikes,
                    "zigzags": a.zigzags,
                    "summary": a.summary(),
                },
            }
            cache.put(key, res)
        tn = res["tn"]
        r["trail_network"] = tn
        found[r["id"]] = res
        detail = f["properties"].setdefault("detail", {})
        detail.setdefault("sources", []).append(source_entry(net))
        txt = check_text(tn["share"], res["length_km"], tn["outside_km"])
        if txt:
            detail.setdefault("checks", []).append(txt)
    cache.save(keep)
    _log(f"  Wanderwegnetz-Abgleich: {cache.hits} aus Cache, {cache.misses} neu berechnet")
    return found


def report_lines(routes: list[dict], found: dict[str, dict], net: TrailNetwork) -> list[str]:
    """Section for pipeline/report.md: share distribution, routes below 90 %, shape artifacts."""
    with_tn = [
        r for r in routes if r.get("trail_network") and r["trail_network"]["share"] is not None
    ]
    bins = [
        (0.99, "≥ 99 %"),
        (0.95, "95–99 %"),
        (0.9, "90–95 %"),
        (0.75, "75–90 %"),
        (0.5, "50–75 %"),
        (0.0, "< 50 %"),
    ]
    dist: dict[str, int] = {label: 0 for _, label in bins}
    for r in with_tn:
        s = r["trail_network"]["share"]
        dist[next(label for lo, label in bins if s >= lo)] += 1
    m = net.meta
    lines = [
        "## Abgleich mit dem offiziellen Wanderwegnetz (swissTLM3D)",
        "",
        (
            f"Quelle: swissTLM3D Wanderwege ({ATTRIBUTION}, OGD), Stand {(m.get('updated') or '')[:10]}, "
            f"`{m.get('url', '')}` (SHA-256 `{m.get('sha256', '')[:12]}…`). Track alle {SAMPLE_M:.0f} m "
            f"abgetastet; ≤ {MATCH_TOL_M:.0f} m vom Netz = auf dem Wanderweg. Abschnitte ausserhalb der "
            "Schweiz zählen nicht (keine Netzdaten)."
        ),
        "",
        "Verteilung des Anteils: " + ", ".join(f"{k}: {v}" for k, v in dist.items()),
        "",
    ]
    low = sorted(
        (r for r in with_tn if r["trail_network"]["share"] < 0.9),
        key=lambda r: r["trail_network"]["share"],
    )
    lines += [
        f"### Routen unter 90 % ({len(low)})",
        "",
        "| Route | Verfahren | Anteil | abseits (km-Abschnitte) |",
        "|---|---|---:|---|",
    ]
    for r in low:
        tn = r["trail_network"]
        offs = ", ".join(f"{a:g}–{b:g}" for a, b in tn["off_km"][:8])
        if len(tn["off_km"]) > 8:
            offs += f" … (+{len(tn['off_km']) - 8})"
        lines.append(
            f"| {r['name']} (`{r['id']}`) | {r['track_method']} | "
            f"{tn['share'] * 100:.0f} % | {offs or '–'} |"
        )
    art = [
        (r, found[r["id"]]["artifacts"])
        for r in routes
        if r["id"] in found and found[r["id"]]["artifacts"]["summary"]
    ]
    lines += [
        "",
        f"### Formauffälligkeiten abseits des offiziellen Netzes ({len(art)})",
        "",
        (
            "Gerade Sprünge, Hin-und-her-Spitzen und Zickzack im begangenen Track, die das "
            "offizielle Netz nicht abdeckt (pipeline/trail_network.py, `detect_artifacts`). Bei "
            "Relationen stammt jede Linie aus OSM-Wegen; Ursache ist dann grob erfasste "
            "OSM-Geometrie, eine Schiffs- oder Bahnstrecke in der Relation oder ein Weg ausserhalb "
            "des signalisierten Netzes."
        ),
        "",
        "| Route | Verfahren | Befund | km |",
        "|---|---|---|---|",
    ]
    for r, a in sorted(
        art, key=lambda x: -(len(x[1]["jumps"]) + len(x[1]["spikes"]) + len(x[1]["zigzags"]))
    ):
        kms = sorted([k for k, _ in a["jumps"]] + a["spikes"] + a["zigzags"])
        lines.append(
            f"| {r['name']} (`{r['id']}`) | {r['track_method']} | {a['summary']} | "
            f"{', '.join(f'{k:g}' for k in kms[:10])} |"
        )
    lines.append("")
    return lines
