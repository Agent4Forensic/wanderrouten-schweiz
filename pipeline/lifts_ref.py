"""Independent reference sources for the lifts and the check of OSM against them (DECISIONS Nr. 106).

* **swissTLM3D „Übrige Bahnen“** (swisstopo OGD, „© swisstopo“): every aerial lift of the national
  map as a 3-D line – one vertex per station and pylon, the height at the cable (≈ 5–15 m above the
  ground at pylons, measured against swissALTI3D). Attributes: ``OBJEKTART`` (Luftseilbahn,
  Gondelbahn, Sesselbahn, Skilift, Transportseil, Foerderband, Lift), ``NAME``, ``AUSSER_BET``
  (out of service), ``BETRIEBSBA`` (works/service lift, not public). Only these members of the
  full swissTLM3D ZIP are read, by HTTP range requests (helpers of ``pipeline/tlmfull.py``).
* **BAV „Haltestellen des öffentlichen Verkehrs“** (DiDok-3, data.geo.admin.ch, „öV-Haltestellen
  Bundesamt für Verkehr BAV (O-BY)“): official stops with their means of transport
  (Kabinenbahn, Sesselbahn, Standseilbahn, Zahnradbahn, Aufzug), operator, LV95 position and height.

Pure geometry and matching (tested) plus the download; ``pipeline/lifts.py`` merges the result,
``python -m pipeline.lifts_ref`` prints the check report.
"""

from __future__ import annotations

import csv
import io
import itertools
import json
import math
import time
import zipfile
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from .config import CACHE, USER_AGENT

REF_DIR = CACHE / "lifts"
TLM_DIR = REF_DIR / "tlm"
BAV_DIR = REF_DIR / "bav"
TLM_MEMBER = "swissTLM3D_TLM_UEBRIGE_BAHN"
TLM_EXTS = (".shp", ".shx", ".dbf", ".prj")
BAV_URL = (
    "https://data.geo.admin.ch/ch.bav.haltestellen-oev/haltestellen-oev/"
    "haltestellen-oev_2056_de.csv.zip"
)
BAV_ATTR = "öV-Haltestellen Bundesamt für Verkehr BAV (O-BY)"
TLM_ATTR = "© swisstopo (swissTLM3D)"

# TLM OBJEKTART → our kind (None: not a passenger lift – goods cable, conveyor, lift in a building)
TLM_KIND = {
    "Luftseilbahn": "cable_car",
    "Gondelbahn": "gondola",
    "Sesselbahn": "chair_lift",
    "Skilift": "drag_lift",
    "Transportseil": None,
    "Foerderband": None,
    "Lift": None,
}
# OSM kinds a TLM class may stand for (same physical lift type, finer split in OSM)
TLM_COMPAT = {
    "Luftseilbahn": {"cable_car", "funitel"},
    "Gondelbahn": {"gondola", "mixed_lift", "funitel"},
    "Sesselbahn": {"chair_lift", "mixed_lift"},
    "Skilift": {"drag_lift", "t-bar", "j-bar", "platter", "rope_tow"},
}
# BAV means of transport for aerial lifts (Kabinenbahn = cabins: aerial tramway and gondola)
BAV_AERIAL = {"Kabinenbahn": {"cable_car", "gondola", "funitel", "mixed_lift"},
              "Sesselbahn": {"chair_lift", "mixed_lift"}}

Coord = tuple[float, float]


# ---------------------------------------------------------------------------------------------
# planar geometry (metres; equirectangular, error < 0.1 % over a few km)
# ---------------------------------------------------------------------------------------------


def _k(lat: float) -> tuple[float, float]:
    return 111_320.0 * math.cos(math.radians(lat)), 110_540.0


def dist_m(a: Coord, b: Coord) -> float:
    kx, ky = _k((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky)


def seg_dist_m(p: Coord, a: Coord, b: Coord) -> tuple[float, float]:
    """Distance from p to the segment a–b and the position on it (0…1)."""
    kx, ky = _k(p[1])
    ax, ay = (a[0] - p[0]) * kx, (a[1] - p[1]) * ky
    bx, by = (b[0] - p[0]) * kx, (b[1] - p[1]) * ky
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / l2))
    return math.hypot(ax + t * dx, ay + t * dy), t


def line_dist_m(p: Coord, cs: Sequence[Coord]) -> float:
    if len(cs) == 1:
        return dist_m(p, cs[0])
    return min(seg_dist_m(p, a, b)[0] for a, b in itertools.pairwise(cs))


def line_length_m(cs: Sequence[Coord]) -> float:
    return sum(dist_m(a, b) for a, b in itertools.pairwise(cs))


def sample(cs: Sequence[Coord], step: float = 20.0) -> list[Coord]:
    """Points every ``step`` metres along the line (vertices included)."""
    out: list[Coord] = [tuple(cs[0])]  # type: ignore[list-item]
    for a, b in itertools.pairwise(cs):
        n = max(1, math.ceil(dist_m(a, b) / step))
        out.extend((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                   for i in range(1, n + 1))
    return out


def coverage(a: Sequence[Coord], others: Iterable[Sequence[Coord]], tol: float) -> float:
    """Share of line ``a`` (sampled every 10 m) within ``tol`` metres of any of the other lines."""
    pts = sample(a, 10.0)
    others = list(others)
    if not others:
        return 0.0
    hit = sum(1 for p in pts if any(line_dist_m(p, o) <= tol for o in others))
    return hit / len(pts)


def max_offset_m(a: Sequence[Coord], b: Sequence[Coord]) -> float:
    """Largest distance of a vertex of ``a`` from line ``b`` (a kink or a wrong pylon shows here)."""
    return max(line_dist_m(p, b) for p in a)


def bbox(cs: Sequence[Coord], pad_m: float = 0.0) -> tuple[float, float, float, float]:
    xs = [c[0] for c in cs]
    ys = [c[1] for c in cs]
    kx, ky = _k(sum(ys) / len(ys))
    return (min(xs) - pad_m / kx, min(ys) - pad_m / ky, max(xs) + pad_m / kx, max(ys) + pad_m / ky)


def _overlaps(a: tuple, b: tuple) -> bool:
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


class LineIndex:
    """Grid of line bounding boxes (≈ 1 km cells) for candidate lookups."""

    CELL = 0.01

    def __init__(self, lines: Sequence[Sequence[Coord]], pad_m: float = 0.0) -> None:
        self.boxes = [bbox(cs, pad_m) for cs in lines]
        self.cells: dict[tuple[int, int], list[int]] = defaultdict(list)
        for i, b in enumerate(self.boxes):
            for cx in range(math.floor(b[0] / self.CELL), math.floor(b[2] / self.CELL) + 1):
                for cy in range(math.floor(b[1] / self.CELL), math.floor(b[3] / self.CELL) + 1):
                    self.cells[(cx, cy)].append(i)

    def near(self, box: tuple[float, float, float, float]) -> list[int]:
        out: set[int] = set()
        for cx in range(math.floor(box[0] / self.CELL), math.floor(box[2] / self.CELL) + 1):
            for cy in range(math.floor(box[1] / self.CELL), math.floor(box[3] / self.CELL) + 1):
                out.update(i for i in self.cells.get((cx, cy), ()) if _overlaps(self.boxes[i], box))
        return sorted(out)


# ---------------------------------------------------------------------------------------------
# sources
# ---------------------------------------------------------------------------------------------


@dataclass
class TlmLine:
    uuid: str
    art: str  # OBJEKTART
    name: str | None
    out_of_service: bool | None  # AUSSER_BET: Wahr / Falsch / k_W (unknown → None)
    service: bool | None  # BETRIEBSBA: works lift, not public
    c: list[Coord]
    z: list[float]  # cable height at each vertex (m ü. M.)
    revised: str | None = None  # REVISION_J

    @property
    def kind(self) -> str | None:
        return TLM_KIND.get(self.art)


@dataclass
class BavStop:
    number: str
    name: str
    mode: str  # Verkehrsmittel_Bezeichnung, e.g. "Kabinenbahn", "Sesselbahn / Kabinenbahn"
    typ: str
    operator: str
    c: Coord
    h: float | None

    def modes(self) -> set[str]:
        return {m.strip() for m in self.mode.split("/") if m.strip()}


def _bool(v: str) -> bool | None:
    return {"Wahr": True, "Falsch": False}.get(v)


def fetch_tlm() -> dict:
    """The TLM member for aerial lifts, local in ``TLM_DIR`` (≈ 0.6 MB packed)."""
    meta_path = TLM_DIR / "source.json"
    names = [TLM_MEMBER + e for e in TLM_EXTS]
    if meta_path.exists() and all((TLM_DIR / n).exists() for n in names):
        return json.loads(meta_path.read_text(encoding="utf-8"))
    from .tlmfull import _Range, _stream_member, latest_item

    item, href = latest_item()
    rf = _Range(href)
    z = zipfile.ZipFile(rf)  # central directory only
    by_base = {i.filename.replace("\\", "/").rsplit("/", 1)[-1]: i for i in z.infolist()}
    TLM_DIR.mkdir(parents=True, exist_ok=True)
    for n in names:
        if not (TLM_DIR / n).exists():
            _stream_member(rf, by_base[n], TLM_DIR / n)
    meta = {"collection": "ch.swisstopo.swisstlm3d", "item": item["id"], "url": href,
            "members": names, "licence": "https://www.swisstopo.admin.ch/ogd-conditions",
            "attribution": TLM_ATTR, "retrieved": time.strftime("%Y-%m-%d")}
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


def load_tlm() -> list[TlmLine]:
    from .elevation import _TO_WGS
    from .tlmfull import read_dbf, read_shp

    recs = list(read_dbf(TLM_DIR / f"{TLM_MEMBER}.dbf"))
    out: list[TlmLine] = []
    for i, parts in read_shp(TLM_DIR / f"{TLM_MEMBER}.shp"):
        if not parts or len(parts[0]) < 2:
            continue
        r = recs[i]
        pts = [p for part in parts for p in part]  # one part per line in this layer
        cs = [tuple(round(v, 6) for v in _TO_WGS.transform(x, y)) for x, y, _ in pts]
        out.append(TlmLine(
            uuid=r["UUID"].strip("{}"), art=r["OBJEKTART"], name=r["NAME"] or None,
            out_of_service=_bool(r["AUSSER_BET"]), service=_bool(r["BETRIEBSBA"]),
            c=cs, z=[round(z, 1) for _, _, z in pts], revised=r.get("REVISION_J") or None,
        ))
    return out


def fetch_bav() -> dict:
    """The BAV stop list (CSV in a ZIP, ≈ 2.8 MB), local in ``BAV_DIR``."""
    path = BAV_DIR / "haltestellen-oev_2056_de.csv.zip"
    meta_path = BAV_DIR / "source.json"
    if path.exists() and meta_path.exists():
        return json.loads(meta_path.read_text(encoding="utf-8"))
    import requests

    BAV_DIR.mkdir(parents=True, exist_ok=True)
    r = requests.get(BAV_URL, headers={"User-Agent": USER_AGENT}, timeout=120)
    r.raise_for_status()
    path.write_bytes(r.content)
    meta = {"url": BAV_URL, "attribution": BAV_ATTR, "retrieved": time.strftime("%Y-%m-%d"),
            "bytes": len(r.content)}
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


def load_bav(path: Path | None = None) -> list[BavStop]:
    from .elevation import _TO_WGS

    path = path or BAV_DIR / "haltestellen-oev_2056_de.csv.zip"
    with zipfile.ZipFile(path) as z, z.open("Betriebspunkt.csv") as f:
        rows = list(csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")))
    out = []
    for r in rows:
        if not r["E"] or not r["N"]:
            continue
        lon, lat = _TO_WGS.transform(float(r["E"]), float(r["N"]))
        out.append(BavStop(r["Nummer"], r["Name"], r["Verkehrsmittel_Bezeichnung"],
                           r["Betriebspunkttyp_Bezeichnung"], r["Transportunternehmen_Abkuerzung"],
                           (round(lon, 6), round(lat, 6)), float(r["H"]) if r["H"] else None))
    return out


# ---------------------------------------------------------------------------------------------
# matching OSM ↔ TLM
# ---------------------------------------------------------------------------------------------

# a line counts as the same lift if this share of it lies within MATCH_TOL_M of the other
MATCH_TOL_M = 25.0
MATCH_SHARE = 0.6
# geometry differences reported (metres)
END_OFF_M = 30.0
KINK_M = 25.0


@dataclass
class Match:
    osm: int  # index in the OSM list
    tlm: int  # index in the TLM list
    cov_osm: float  # share of the OSM line near the TLM line
    cov_tlm: float  # share of the TLM line near the OSM line
    end_off: float = 0.0  # larger of the two end distances (best orientation)
    max_off: float = 0.0  # largest distance of an OSM vertex from the TLM line
    reversed: bool = False


@dataclass
class MatchResult:
    pairs: list[Match] = field(default_factory=list)
    osm_only: list[int] = field(default_factory=list)
    tlm_only: list[int] = field(default_factory=list)


def end_offset(a: Sequence[Coord], b: Sequence[Coord]) -> tuple[float, bool]:
    """Larger of the two end distances, for the better orientation (and whether b is reversed)."""
    fw = max(dist_m(a[0], b[0]), dist_m(a[-1], b[-1]))
    bw = max(dist_m(a[0], b[-1]), dist_m(a[-1], b[0]))
    return (fw, False) if fw <= bw else (bw, True)


def match_lines(osm: Sequence[Sequence[Coord]], tlm: Sequence[Sequence[Coord]],
                tol: float = MATCH_TOL_M, share: float = MATCH_SHARE) -> MatchResult:
    """Pairs of lines that run along each other (either line ≥ ``share`` within ``tol`` of the other).

    A lift split into sections differently in the two sources gives several pairs; a line without
    any partner is listed as ``osm_only`` / ``tlm_only``."""
    ix = LineIndex(tlm, pad_m=tol)
    res = MatchResult()
    has_osm: set[int] = set()
    for i, a in enumerate(osm):
        found = False
        for j in ix.near(bbox(a, tol)):
            b = tlm[j]
            ca = coverage(a, [b], tol)
            cb = coverage(b, [a], tol)
            if max(ca, cb) < share:
                continue
            off, rev = end_offset(a, b)
            res.pairs.append(Match(i, j, round(ca, 3), round(cb, 3), round(off, 1),
                                   round(max_offset_m(a, b), 1), rev))
            has_osm.add(j)
            found = True
        if not found:
            res.osm_only.append(i)
    res.tlm_only = [j for j in range(len(tlm)) if j not in has_osm]
    return res


def best_partner(pairs: Iterable[Match], by: str) -> dict[int, Match]:
    """The best pair per OSM (``by="osm"``) or TLM line: highest mutual coverage."""
    out: dict[int, Match] = {}
    for m in pairs:
        k = m.osm if by == "osm" else m.tlm
        if k not in out or min(m.cov_osm, m.cov_tlm) > min(out[k].cov_osm, out[k].cov_tlm):
            out[k] = m
    return out


def stops_near(stops: Sequence[BavStop], c: Coord, radius: float,
               modes: set[str] | None = None) -> list[tuple[float, BavStop]]:
    """BAV stops within ``radius`` metres (optionally only these means of transport), nearest first."""
    out = []
    for s in stops:
        if abs(s.c[1] - c[1]) > 0.01 or abs(s.c[0] - c[0]) > 0.015:
            continue
        if modes is not None and not (s.modes() & modes):
            continue
        d = dist_m(c, s.c)
        if d <= radius:
            out.append((d, s))
    return sorted(out, key=lambda t: t[0])


_CH: list | None = None


def in_switzerland(c: Coord) -> bool:
    """Point inside the Swiss border (swissBOUNDARIES3D outline of the app, ≈ 40 m simplified).
    swissTLM3D also covers Liechtenstein, the OSM extract does not."""
    global _CH
    if _CH is None:
        path = Path(__file__).resolve().parent.parent / "src" / "map" / "ch-outline.json"
        _CH = json.loads(path.read_text(encoding="utf-8"))["polygons"]
    x, y = c
    for poly in _CH:
        inside = False
        for ring in poly:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
                if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                    inside = not inside
        if inside:
            return True
    return False
