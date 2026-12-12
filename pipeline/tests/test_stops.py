"""Stops and lines from a small GTFS fixture (no network)."""

from __future__ import annotations

import datetime as dt
import json
import zipfile
from pathlib import Path

import pytest

from pipeline import stops as S

GTFS = {
    "agency.txt": """agency_id,agency_name,agency_url,agency_timezone
11,Schweizerische Bundesbahnen SBB,https://www.sbb.ch,Europe/Zurich
801,PostAuto AG,https://www.postauto.ch,Europe/Zurich
""",
    "stops.txt": """stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code
Parent8507000,Bern,46.94883,7.43913,1,,
8507000:0:1,Bern,46.94880,7.43900,,Parent8507000,1
8507000:0:2,Bern,46.94885,7.43920,,Parent8507000,2
8507000:0:3,Bern,46.94890,7.43930,,Parent8507000,3
8507000:E,Bern Eingang,46.94800,7.43800,2,Parent8507000,
Parent8508500,Interlaken Ost,46.69060,7.86900,1,,
8508500:0:1,Interlaken Ost,46.69060,7.86900,,Parent8508500,1
8573102,"Grindelwald, Terminal",46.62600,8.02200,,,
8573103,"Grindelwald, Bahnhof",46.62400,8.03400,,,
8700011,Paris Gare de Lyon,48.84400,2.37400,,,
""",
    "routes.txt": """route_id,agency_id,route_short_name,route_long_name,route_desc,route_type
r-ic,11,IC61,,IC,102
r-s,11,S44,,S,109
r-bus,801,121,,B,700
r-tgv,11,TGV,,TGV,101
""",
    "trips.txt": """route_id,service_id,trip_id,trip_headsign,direction_id
r-ic,s1,t1,Interlaken Ost,0
r-ic,s1,t2,Basel SBB,1
r-ic,s1,t3,Interlaken Ost,0
r-s,s1,t4,,0
r-bus,s1,t5,"Grindelwald, Bahnhof",0
r-bus,s1,t6,"Grindelwald, Terminal",1
r-tgv,s1,t7,Paris Gare de Lyon,0
""",
    # t2 has its rows unsorted by stop_sequence; t5 drops off only at the end
    "stop_times.txt": """trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type
t1,08:00:00,08:02:00,8507000:0:1,1,0,0
t1,08:55:00,08:55:00,8508500:0:1,2,0,0
t2,09:00:00,09:00:00,8507000:0:2,2,0,0
t2,08:00:00,08:04:00,8508500:0:1,1,0,0
t3,10:00:00,10:02:00,8507000:0:1,1,0,0
t3,10:55:00,10:55:00,8508500:0:1,2,0,0
t4,07:00:00,07:00:00,8507000:0:3,1,0,0
t4,07:30:00,07:30:00,Parent8508500,2,0,0
t5,09:10:00,09:10:00,8573102,1,0,1
t5,09:20:00,09:20:00,8573103,2,1,0
t6,09:30:00,09:30:00,8573103,1,0,0
t6,09:40:00,09:40:00,8573102,2,0,0
t7,06:00:00,06:00:00,8507000:0:2,1,0,1
t7,10:00:00,10:00:00,8700011,2,1,0
""",
    "feed_info.txt": """feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version
SBB,https://opentransportdata.swiss,DE,20261213,20271211,20261210
""",
}


def _zip(tmp_path: Path, files: dict[str, str]) -> Path:
    p = tmp_path / "gtfs_fp2027_20261210.zip"
    with zipfile.ZipFile(p, "w") as z:
        for name, text in files.items():
            z.writestr(name, text)
    return p


@pytest.fixture
def built(tmp_path):
    feed = S.Feed(_zip(tmp_path, GTFS))
    try:
        out, stats = S.build(feed, 2027, "gtfs_fp2027_20261210.zip", progress_every=0)
    finally:
        feed.close()
    return out, stats


def _stop(out: dict, name: str) -> list:
    return next(s for s in out["stops"] if s[0] == name)


def _lines_at(out: dict, name: str) -> dict[str, list[str] | int]:
    s = _stop(out, name)
    res: dict[str, list[str] | int] = {}
    for e in s[5]:
        label = out["lines"][e[0]][0]
        res[label] = e[1] if e[1] == -1 else [out["heads"][h] for h in e[1]]
    return res


def test_parent_station_folds_platforms(built):
    out, _ = built
    bern = _stop(out, "Bern")
    assert bern[4] == 3  # three platforms, the entrance does not count
    assert (bern[1], bern[2]) == (7.43913, 46.94883)  # position of the parent station
    assert bern[6] == "8507000"
    assert [s[0] for s in out["stops"]].count("Bern") == 1


def test_lines_and_directions_only_from_timetable(built):
    out, _ = built
    assert _lines_at(out, "Bern") == {
        "IC61": ["Interlaken Ost"],  # two trips, one direction
        "S44": ["Interlaken Ost"],  # no head sign → last stop of the trip
        "TGV": ["Paris Gare de Lyon"],
    }
    # Interlaken: IC61 departs towards Basel and ends here from Bern; S44 only ends here
    assert _lines_at(out, "Interlaken Ost") == {"IC61": ["Basel SBB"], "S44": -1}


def test_pickup_and_drop_off_respected(built):
    out, _ = built
    # t5 picks up at the Terminal, t6 departs at Bahnhof: each stop has one departing direction
    assert _lines_at(out, "Grindelwald, Terminal") == {"121": ["Grindelwald, Bahnhof"]}
    assert _lines_at(out, "Grindelwald, Bahnhof") == {"121": ["Grindelwald, Terminal"]}


def test_far_stops_left_out(built):
    out, stats = built
    assert "Paris Gare de Lyon" not in [s[0] for s in out["stops"]]
    assert stats["stops"] == 4


def test_modes_operators_and_types(built):
    out, _ = built
    by_label = {ln[0]: ln for ln in out["lines"]}
    assert out["agencies"][by_label["121"][2]] == "PostAuto AG"
    assert out["agencies"][by_label["IC61"][2]] == "Schweizerische Bundesbahnen SBB"
    assert by_label["S44"][1] == 109 and out["types"]["109"] == "S-Bahn"
    assert by_label["121"][3] == "B"
    bern = _stop(out, "Bern")
    assert bern[3] == 1 << S.MODES.index("rail")
    assert _stop(out, "Grindelwald, Bahnhof")[3] == 1 << S.MODES.index("bus")


def test_validity_and_source(built):
    out, _ = built
    src = out["source"]
    assert (src["valid_from"], src["valid_to"]) == ("2026-12-13", "2027-12-11")
    assert src["year"] == 2027 and "opentransportdata.swiss" in src["name"]
    assert src["file"] == "gtfs_fp2027_20261210.zip"


def test_unsorted_trip_rows_use_stop_sequence(built):
    out, _ = built
    # t2 lists Bern (seq 2) before Interlaken (seq 1): the direction is still Basel from Interlaken
    assert "Basel SBB" not in (_lines_at(out, "Bern").get("IC61") or [])


def test_validity_from_calendar_without_feed_info(tmp_path):
    files = dict(GTFS)
    del files["feed_info.txt"]
    files["calendar.txt"] = (
        "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
        "s1,1,1,1,1,1,0,0,20261213,20270630\ns2,0,0,0,0,0,1,1,20270101,20271211\n"
    )
    feed = S.Feed(_zip(tmp_path, files))
    v = S.validity(feed)
    feed.close()
    assert (v["from"], v["to"]) == ("2026-12-13", "2027-12-11")


def test_directory_feed_and_json_roundtrip(tmp_path):
    d = tmp_path / "dir"
    d.mkdir()
    for name, text in GTFS.items():
        (d / name).write_text(text, encoding="utf-8")
    feed = S.Feed(d)
    out, _ = S.build(feed, None, None, progress_every=0)
    path = tmp_path / "stops.json"
    S.write(out, path)
    back = json.loads(path.read_text(encoding="utf-8"))
    assert back["stops"] == out["stops"]


@pytest.mark.parametrize(("rt", "mode"), [
    (102, "rail"), (109, "rail"), (116, "rail"), (2, "rail"), (700, "bus"), (715, "bus"),
    (3, "bus"), (900, "tram"), (0, "tram"), (1000, "ship"), (4, "ship"), (1300, "aerial"),
    (6, "aerial"), (1400, "funicular"), (7, "funicular"), (401, "metro"), (1500, "other"),
    (1700, "other"),
])
def test_route_mode(rt, mode):
    assert S.route_mode(rt) == mode


def test_type_labels():
    assert S.type_label(116) == "Zahnradbahn"
    assert S.type_label(1300) == "Luftseilbahn"
    assert S.type_label(1099) == "Schiff"  # unknown extended type → its group


def test_uic():
    assert S.uic_of("Parent8507000") == "8507000"
    assert S.uic_of("8507000:0:3") == "8507000"
    assert S.uic_of("8573102") == "8573102"
    assert S.uic_of("ch:1:sloid:7000") is None


def test_timetable_year():
    assert S.timetable_change(2026) == dt.date(2026, 12, 13)
    assert S.timetable_change(2027) == dt.date(2027, 12, 12)
    assert S.timetable_year(dt.date(2026, 6, 1)) == 2026
    assert S.timetable_year(dt.date(2026, 12, 6)) == 2027
    assert S.timetable_year(dt.date(2026, 12, 5)) == 2026


def test_natural_sort():
    assert sorted(["S12", "S2", "10", "2"], key=S._natural) == ["2", "10", "S2", "S12"]


def test_didok_column_gives_stop_number(tmp_path):
    files = dict(GTFS)
    files["stops.txt"] = (
        "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code,didok\n"
        "Parentch:1:sloid:7380,Grindelwald,46.62436,8.03331,1,,,8507380\n"
        "ch:1:sloid:7380:0:736,Grindelwald,46.62441,8.03282,,Parentch:1:sloid:7380,3,8507380\n"
    )
    feed = S.Feed(_zip(tmp_path, files))
    stops, to_key = S.read_stops(feed)
    feed.close()
    s = stops["Parentch:1:sloid:7380"]
    assert (s.uic, s.platforms) == ("8507380", 1)
    assert to_key["ch:1:sloid:7380:0:736"] == "Parentch:1:sloid:7380"
