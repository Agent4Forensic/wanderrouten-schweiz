"""Public transport stops with every line that stops there (``data/stops.json``).

Source: the official Swiss timetable as GTFS from opentransportdata.swiss (Open Data Plattform
Mobilität Schweiz, file-based data: free, no registration; attribution "opentransportdata.swiss").
The ZIP (≈ 100–200 MB, several GB unpacked) is downloaded once into ``pipeline/cache/gtfs/``
(not versioned) and read as a stream – ``stop_times.txt`` row by row with the csv module, never
unpacked to disk and never loaded as a whole.

What is taken (nothing estimated, lines only from the timetable):

* stops: parent stations (``location_type=1``) with their platforms/edges folded in – the
  platforms only as a count; stops without parent stand for themselves. Only stops inside a box
  around Switzerland (border stops included, far-away international stops left out).
* per stop and line (``routes.txt`` route): number, kind of transport from ``route_type``
  (basic GTFS and the extended HVT types used in Switzerland), operator (``agency.txt``) and the
  directions = head signs of the trips that *depart* there (``trip_headsign``, else the last stop
  of the trip); a line that only ends there is marked as such.
* validity of the timetable (``feed_info.txt``, else ``calendar.txt``/``calendar_dates.txt``).

Run: ``python -m pipeline.stops [--year 2027] [--force]`` (download with progress and time
limit, then ≈ 1–3 min for the stream pass).
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import re
import sys
import time
import zipfile
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import CACHE, DATA, USER_AGENT

STOPS_VERSION = 1
GTFS_DIR = CACHE / "gtfs"
OUT_FILE = DATA / "stops.json"
PERMALINK = "https://data.opentransportdata.swiss/dataset/timetable-{year}-gtfs2020/permalink"
SOURCE_PAGE = "https://data.opentransportdata.swiss/dataset/timetable-{year}-gtfs2020"
TERMS = "https://opentransportdata.swiss/de/terms-of-use/"
# lon/lat box around Switzerland (+ a few km): border stops stay, Paris/Milano/Hamburg go
BBOX = (5.85, 45.75, 10.60, 47.90)
# per stop and line at most this many directions (most frequent first); the rest is counted
MAX_DIRS = 6
DOWNLOAD_TIMEOUT_S = 30 * 60

# ------------------------------------------------------------------------------------------
# kind of transport from route_type
# ------------------------------------------------------------------------------------------

# app modes: rail, tram, metro, bus, ship, aerial (cable car/gondola/chair), funicular, other
MODES = ("rail", "tram", "metro", "bus", "ship", "aerial", "funicular", "other")

# German labels of the GTFS route types (basic + extended "Hierarchical Vehicle Types")
TYPE_LABEL = {
    0: "Tram", 1: "Metro", 2: "Bahn", 3: "Bus", 4: "Schiff", 5: "Standseilbahn (Kabelstrassenbahn)",
    6: "Luftseilbahn", 7: "Standseilbahn", 11: "Trolleybus", 12: "Einschienenbahn",
    100: "Bahn", 101: "Hochgeschwindigkeitszug", 102: "Fernverkehrszug", 103: "Interregio",
    104: "Autozug", 105: "Nachtzug", 106: "Regionalzug", 107: "Touristischer Zug",
    108: "Pendelzug", 109: "S-Bahn", 110: "Ersatzzug", 111: "Sonderzug", 112: "Lastwagenzug",
    113: "Alle Bahndienste", 114: "Grenzüberschreitender Zug", 115: "Fahrzeugtransport (Bahn)",
    116: "Zahnradbahn", 117: "Bahn (Zusatzangebot)",
    200: "Reisebus", 201: "Internationaler Reisebus", 202: "Fernbus", 204: "Regionaler Reisebus",
    400: "Stadtbahn", 401: "Metro", 402: "U-Bahn", 403: "Stadtbahn", 405: "Einschienenbahn",
    700: "Bus", 701: "Regionalbus", 702: "Expressbus", 704: "Ortsbus", 705: "Nachtbus",
    706: "Postauto", 710: "Ausflugsbus", 711: "Shuttlebus", 712: "Schulbus", 714: "Bahnersatzbus",
    715: "Rufbus", 716: "Bus",
    800: "Trolleybus", 900: "Tram", 1000: "Schiff", 1200: "Fähre", 1300: "Luftseilbahn",
    1301: "Gondelbahn", 1302: "Luftseilbahn", 1303: "Aufzug", 1304: "Sesselbahn",
    1305: "Skilift", 1306: "Kleinkabinenbahn",
    1400: "Standseilbahn", 1500: "Taxi", 1501: "Gemeinschaftstaxi", 1700: "Diverses",
    1701: "Seilbahn", 1702: "Pferdekutsche",
}


def route_mode(rt: int) -> str:
    """App mode of a GTFS route_type (basic 0–12 or extended 100–1799)."""
    basic = {0: "tram", 1: "metro", 2: "rail", 3: "bus", 4: "ship", 5: "funicular",
             6: "aerial", 7: "funicular", 11: "bus", 12: "rail"}
    if rt in basic:
        return basic[rt]
    if 100 <= rt < 200:
        return "rail"
    if 200 <= rt < 300 or 700 <= rt < 900:
        return "bus"
    if 400 <= rt < 500:
        return "metro"
    if 900 <= rt < 1000:
        return "tram"
    if 1000 <= rt < 1100 or 1200 <= rt < 1300:
        return "ship"
    if rt == 1303:  # elevator
        return "other"
    if 1300 <= rt < 1400 or rt == 1701:
        return "aerial"
    if 1400 <= rt < 1500:
        return "funicular"
    return "other"


def type_label(rt: int) -> str:
    """German label; unknown extended types fall back to their group."""
    if rt in TYPE_LABEL:
        return TYPE_LABEL[rt]
    group = rt - rt % 100
    return TYPE_LABEL.get(group, "ÖV")


# ------------------------------------------------------------------------------------------
# timetable year and download
# ------------------------------------------------------------------------------------------


def timetable_change(year: int) -> dt.date:
    """Swiss timetable change: the Sunday after the second Saturday in December."""
    d = dt.date(year, 12, 1)
    first_sat = d + dt.timedelta(days=(5 - d.weekday()) % 7)
    return first_sat + dt.timedelta(days=8)


def timetable_year(today: dt.date) -> int:
    """Timetable year to use: from one week before the change on, the coming year (hikes are
    planned ahead; the new timetable is published well before the change)."""
    if today >= timetable_change(today.year) - dt.timedelta(days=7):
        return today.year + 1
    return today.year


def cached_zip(year: int) -> Path | None:
    """Newest downloaded GTFS ZIP for this timetable year, if any."""
    files = sorted(GTFS_DIR.glob(f"gtfs_fp{year}_*.zip"))
    return files[-1] if files else None


def download(year: int, force: bool = False, limit_s: float = DOWNLOAD_TIMEOUT_S) -> Path:
    """Download the GTFS ZIP once (progress on stdout, time limit); returns the cached file."""
    import requests

    have = cached_zip(year)
    if have and not force:
        print(f"  vorhanden: {have.relative_to(CACHE.parent.parent)} (mit --force neu laden)")
        return have
    GTFS_DIR.mkdir(parents=True, exist_ok=True)
    url = PERMALINK.format(year=year)
    t0 = time.monotonic()
    with requests.get(url, headers={"User-Agent": USER_AGENT}, stream=True,
                      timeout=(30, 120), allow_redirects=True) as r:
        r.raise_for_status()
        name = Path(r.url.split("?")[0]).name
        if not re.fullmatch(rf"gtfs_fp{year}_\d{{8}}\.zip", name):
            name = f"gtfs_fp{year}_{dt.date.today():%Y%m%d}.zip"
        total = int(r.headers.get("Content-Length") or 0)
        part = GTFS_DIR / (name + ".part")
        done, next_report = 0, 0
        with part.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
                done += len(chunk)
                if time.monotonic() - t0 > limit_s:
                    part.unlink(missing_ok=True)
                    raise TimeoutError(f"Download nach {limit_s:.0f} s abgebrochen")
                if done >= next_report:
                    pct = f" ({done / total:.0%})" if total else ""
                    print(f"  geladen {done / 1e6:.0f} MB{pct}", flush=True)
                    next_report += 25 << 20
    dest = GTFS_DIR / name
    part.replace(dest)
    print(f"  fertig: {dest.name}, {done / 1e6:.0f} MB in {time.monotonic() - t0:.0f} s")
    return dest


# ------------------------------------------------------------------------------------------
# reading (streaming)
# ------------------------------------------------------------------------------------------


class Feed:
    """GTFS files from a ZIP or a directory, each read row by row."""

    def __init__(self, path: Path):
        self.path = path
        self._zip = zipfile.ZipFile(path) if path.is_file() else None

    def has(self, name: str) -> bool:
        if self._zip:
            return name in self._zip.namelist()
        return (self.path / name).exists()

    def rows(self, name: str) -> Iterator[dict[str, str]]:
        if not self.has(name):
            return
        if self._zip:
            with self._zip.open(name) as raw:
                yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))
        else:
            with (self.path / name).open(encoding="utf-8-sig", newline="") as f:
                yield from csv.DictReader(f)

    def close(self) -> None:
        if self._zip:
            self._zip.close()


@dataclass
class StopAgg:
    key: str
    name: str
    lon: float
    lat: float
    platforms: int = 0
    uic: str | None = None
    # route index → Counter(head sign index) of departing trips
    deps: dict[int, Counter] = field(default_factory=lambda: defaultdict(Counter))
    # route indexes that only arrive here (end of the trip)
    arr: set[int] = field(default_factory=set)


def uic_of(stop_id: str) -> str | None:
    """Seven-digit stop number (UIC/DiDok) of a Swiss GTFS stop id, e.g. "8503000",
    "Parent8503000", "8503000:0:3" → "8503000"; usable for the stationboard."""
    m = re.match(r"(?:Parent)?(\d{7})(?::|$|P$)", stop_id)
    return m.group(1) if m else None


def _in_box(lon: float, lat: float) -> bool:
    return BBOX[0] <= lon <= BBOX[2] and BBOX[1] <= lat <= BBOX[3]


def read_stops(feed: Feed) -> tuple[dict[str, StopAgg], dict[str, str]]:
    """Parent stations (with platform count) and the map stop_id → parent key."""
    parents: dict[str, StopAgg] = {}
    # id, parent, name, lon, lat, DiDok number (Swiss feed: column "didok")
    children: list[tuple[str, str, str, float, float, str]] = []
    to_key: dict[str, str] = {}
    for r in feed.rows("stops.txt"):
        sid = r["stop_id"]
        lt = (r.get("location_type") or "0").strip() or "0"
        try:
            lat, lon = float(r["stop_lat"]), float(r["stop_lon"])
        except (TypeError, ValueError):
            continue
        parent = (r.get("parent_station") or "").strip()
        didok = (r.get("didok") or "").strip()
        if lt == "1":
            parents[sid] = StopAgg(sid, r["stop_name"].strip(), lon, lat,
                                   uic=didok if re.fullmatch(r"\d{7}", didok) else uic_of(sid))
        elif lt in ("0", ""):
            children.append((sid, parent, r["stop_name"].strip(), lon, lat, didok))
        # entrances (2), generic nodes (3) and boarding areas (4) are not stops
    for sid, parent, name, lon, lat, didok in children:
        uic = didok if re.fullmatch(r"\d{7}", didok) else uic_of(sid)
        key = parent or sid
        if key not in parents:  # no parent row: the (first) platform stands in
            parents[key] = StopAgg(key, name, lon, lat)
        p = parents[key]
        if parent:
            p.platforms += 1
        p.uic = p.uic or uic
        to_key[sid] = key
    for k in parents:
        to_key.setdefault(k, k)
    return parents, to_key


@dataclass
class Tables:
    routes: list[dict[str, Any]]  # index → route record
    route_ix: dict[str, int]
    agencies: list[str]
    heads: list[str]
    head_ix: dict[str, int]
    trips: dict[str, tuple[int, int]]  # trip_id → (route index, head sign index or -1)

    def head(self, s: str) -> int:
        i = self.head_ix.get(s)
        if i is None:
            i = self.head_ix[s] = len(self.heads)
            self.heads.append(s)
        return i


def read_tables(feed: Feed) -> Tables:
    agency_names: dict[str, str] = {}
    for r in feed.rows("agency.txt"):
        agency_names[r.get("agency_id") or ""] = (r.get("agency_name") or "").strip()
    agencies: list[str] = []
    a_ix: dict[str, int] = {}
    routes: list[dict[str, Any]] = []
    route_ix: dict[str, int] = {}
    for r in feed.rows("routes.txt"):
        aid = r.get("agency_id") or ""
        if aid not in agency_names and len(agency_names) == 1:
            aid = next(iter(agency_names))
        an = agency_names.get(aid, "")
        if an not in a_ix:
            a_ix[an] = len(agencies)
            agencies.append(an)
        try:
            rt = int(r.get("route_type") or "-1")
        except ValueError:
            rt = -1
        route_ix[r["route_id"]] = len(routes)
        routes.append({
            "short": (r.get("route_short_name") or "").strip(),
            "long": (r.get("route_long_name") or "").strip(),
            "desc": (r.get("route_desc") or "").strip(),
            "type": rt,
            "agency": a_ix[an],
        })
    t = Tables(routes, route_ix, agencies, [], {}, {})
    for r in feed.rows("trips.txt"):
        ri = route_ix.get(r["route_id"])
        if ri is None:
            continue
        hs = (r.get("trip_headsign") or "").strip()
        t.trips[r["trip_id"]] = (ri, t.head(hs) if hs else -1)
    return t


def _flag(v: str | None) -> bool:
    """pickup_type / drop_off_type: 1 = not available; empty/0/2/3 = possible."""
    return (v or "0").strip() != "1"


def scan_stop_times(feed: Feed, tables: Tables, to_key: dict[str, str],
                    stops: dict[str, StopAgg], progress_every: int = 5_000_000) -> dict[str, int]:
    """One pass over stop_times.txt, trip by trip (rows of one trip are consecutive in GTFS
    exports; a trip seen again later is processed as its own piece and counted)."""
    stats = {"rows": 0, "trips": 0, "split_trips": 0, "unknown_trip": 0, "unknown_stop": 0}
    seen: set[str] = set()
    cur: str | None = None
    buf: list[tuple[int, str, bool, bool]] = []
    t0 = time.monotonic()

    def flush() -> None:
        if cur is None or not buf:
            return
        info = tables.trips.get(cur)
        if info is None:
            stats["unknown_trip"] += 1
            return
        if cur in seen:
            stats["split_trips"] += 1
        seen.add(cur)
        stats["trips"] += 1
        ri, hi = info
        buf.sort()
        last_key = buf[-1][1]
        if hi < 0:  # no head sign: the last stop of the trip
            hi = tables.head(stops[last_key].name) if last_key in stops else -1
        n = len(buf)
        for i, (_, key, pick, drop) in enumerate(buf):
            s = stops.get(key)
            if s is None:
                continue
            if i < n - 1 and pick and key != last_key:
                if hi >= 0:
                    s.deps[ri][hi] += 1
                else:  # departs here, direction unknown (last stop outside the area)
                    s.deps.setdefault(ri, Counter())
            elif drop and i > 0:
                s.arr.add(ri)

    for r in feed.rows("stop_times.txt"):
        stats["rows"] += 1
        tid = r["trip_id"]
        if tid != cur:
            flush()
            cur, buf = tid, []
        key = to_key.get(r["stop_id"])
        if key is None:
            stats["unknown_stop"] += 1
            continue
        try:
            seq = int(r["stop_sequence"])
        except (TypeError, ValueError):
            seq = len(buf)
        buf.append((seq, key, _flag(r.get("pickup_type")), _flag(r.get("drop_off_type"))))
        if progress_every and stats["rows"] % progress_every == 0:
            print(f"  stop_times: {stats['rows'] / 1e6:.0f} Mio. Zeilen, "
                  f"{time.monotonic() - t0:.0f} s", flush=True)
    flush()
    return stats


def _date(s: str | None) -> str | None:
    s = (s or "").strip()
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if re.fullmatch(r"\d{8}", s) else None


def validity(feed: Feed) -> dict[str, str | None]:
    """Validity of the timetable: feed_info, else the span of calendar/calendar_dates."""
    for r in feed.rows("feed_info.txt"):
        a, b = _date(r.get("feed_start_date")), _date(r.get("feed_end_date"))
        if a or b:
            return {"from": a, "to": b, "version": (r.get("feed_version") or "").strip() or None,
                    "publisher": (r.get("feed_publisher_name") or "").strip() or None}
    lo: str | None = None
    hi: str | None = None
    for r in feed.rows("calendar.txt"):
        a, b = _date(r.get("start_date")), _date(r.get("end_date"))
        if a and (lo is None or a < lo):
            lo = a
        if b and (hi is None or b > hi):
            hi = b
    for r in feed.rows("calendar_dates.txt"):
        d = _date(r.get("date"))
        if d and (r.get("exception_type") or "").strip() == "1":
            lo = d if lo is None or d < lo else lo
            hi = d if hi is None or d > hi else hi
    return {"from": lo, "to": hi, "version": None, "publisher": None}


# ------------------------------------------------------------------------------------------
# output
# ------------------------------------------------------------------------------------------


def line_label(r: dict[str, Any]) -> str:
    """Line number as shown on the vehicle: short name, else long name, else category."""
    return r["short"] or r["long"] or r["desc"] or "?"


def build(feed: Feed, year: int | None, source_file: str | None,
          progress_every: int = 5_000_000) -> tuple[dict, dict[str, int]]:
    stops, to_key = read_stops(feed)
    stops = {k: s for k, s in stops.items() if _in_box(s.lon, s.lat)}
    print(f"  Haltestellen im Gebiet: {len(stops)}", flush=True)
    tables = read_tables(feed)
    print(f"  Linien: {len(tables.routes)}, Fahrten: {len(tables.trips)}", flush=True)
    stats = scan_stop_times(feed, tables, to_key, stops, progress_every)

    # only stops served by at least one line; only lines/operators/head signs that are used
    served = [s for s in stops.values() if s.deps or s.arr]
    used_routes = sorted({ri for s in served for ri in (*s.deps, *s.arr)})
    r_new = {ri: i for i, ri in enumerate(sorted(
        used_routes, key=lambda ri: (route_mode(tables.routes[ri]["type"]),
                                     _natural(line_label(tables.routes[ri])), ri)))}
    used_ag = sorted({tables.routes[ri]["agency"] for ri in used_routes},
                     key=lambda a: tables.agencies[a])
    a_new = {a: i for i, a in enumerate(used_ag)}
    used_heads: dict[int, int] = {}
    heads_out: list[str] = []
    lines_out: list[list[Any]] = [[] for _ in r_new]
    for ri, i in r_new.items():
        r = tables.routes[ri]
        lines_out[i] = [line_label(r), r["type"], a_new[r["agency"]], r["desc"],
                        r["long"] if r["long"] and r["long"] != line_label(r) else ""]

    def head_idx(hi: int) -> int:
        if hi not in used_heads:
            used_heads[hi] = len(heads_out)
            heads_out.append(tables.heads[hi])
        return used_heads[hi]

    stops_out = []
    for s in sorted(served, key=lambda s: (s.name, s.key)):
        entries = []
        for ri in sorted({*s.deps, *s.arr}, key=lambda ri: r_new[ri]):
            c = s.deps.get(ri)
            if c is not None:
                top = [h for h, _ in sorted(c.items(), key=lambda kv: (-kv[1], tables.heads[kv[0]]))]
                dirs = [head_idx(h) for h in top[:MAX_DIRS]]
                more = len(top) - len(dirs)
                entries.append([r_new[ri], dirs, more] if more else [r_new[ri], dirs])
            else:  # the line only ends here
                entries.append([r_new[ri], -1])
        modes = 0
        for ri in {*s.deps, *s.arr}:
            modes |= 1 << MODES.index(route_mode(tables.routes[ri]["type"]))
        rec = [s.name, round(s.lon, 5), round(s.lat, 5), modes, s.platforms, entries,
               s.uic or ""]
        stops_out.append(rec)

    valid = validity(feed)
    out = {
        "version": STOPS_VERSION,
        "source": {
            "name": "Fahrplan Schweiz (GTFS), opentransportdata.swiss",
            "url": SOURCE_PAGE.format(year=year) if year else None,
            "terms": TERMS,
            "file": source_file,
            "year": year,
            "valid_from": valid["from"],
            "valid_to": valid["to"],
            "feed_version": valid["version"],
            "retrieved": dt.date.today().isoformat(),
        },
        "modes": list(MODES),
        "types": {str(t): type_label(t) for t in sorted({ln[1] for ln in lines_out})},
        "agencies": [tables.agencies[a] for a in used_ag],
        "heads": heads_out,
        # [label, route_type, agency index, category (route_desc), long name or ""]
        "lines": lines_out,
        # [name, lon, lat, mode bits, platforms, [[line, [head indexes], more?] | [line, -1]], uic]
        "stops": stops_out,
    }
    stats.update(stops=len(stops_out), lines=len(lines_out), agencies=len(used_ag),
                 heads=len(heads_out), unserved=len(stops) - len(served))
    return out, stats


def _natural(s: str) -> tuple:
    """Sort key: "S2" before "S12", "2" before "10"."""
    return tuple((0, int(p), "") if p.isdigit() else (1, 0, p.lower())
                 for p in re.findall(r"\d+|\D+", s))


def write(out: dict, path: Path = OUT_FILE) -> int:
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path.stat().st_size


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Haltestellen und Linien aus dem GTFS-Fahrplan")
    ap.add_argument("--year", type=int, default=None, help="Fahrplanjahr (Standard: automatisch)")
    ap.add_argument("--force", action="store_true", help="GTFS neu herunterladen")
    ap.add_argument("--file", type=Path, default=None, help="vorhandene GTFS-ZIP verwenden")
    a = ap.parse_args(argv)
    year = a.year or timetable_year(dt.date.today())
    path = a.file or download(year, a.force)
    t0 = time.monotonic()
    feed = Feed(path)
    try:
        out, stats = build(feed, year, path.name)
    finally:
        feed.close()
    size = write(out)
    import gzip

    gz = len(gzip.compress(OUT_FILE.read_bytes(), 9))
    print(f"  {stats}", file=sys.stdout)
    print(f"  Fahrplan {year}, gültig {out['source']['valid_from']} – {out['source']['valid_to']}; "
          f"{size / 1e6:.2f} MB, gzip {gz / 1e6:.2f} MB → {OUT_FILE.relative_to(DATA.parent)} "
          f"({time.monotonic() - t0:.0f} s)")


if __name__ == "__main__":
    main()
