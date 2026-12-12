from pipeline.cantons import Canton, region_for
from pipeline.catalog import display_name, slug, tier_of
from pipeline.pois import Poi, PoiGrid
from pipeline.routes import official_figures


def test_tier_of():
    base = {"type": "route", "route": "hiking", "network": "rwn"}
    assert tier_of({**base, "operator": "Wanderland Schweiz", "name": "X"}) == "schweizmobil"
    assert tier_of({**base, "website": "https://www.schweizmobil.ch/x"}) == "schweizmobil"
    assert tier_of({**base, "name": "Höhenweg"}) == "osm"
    assert tier_of({**base}) is None  # unnamed, not SchweizMobil
    assert tier_of({**base, "type": "superroute", "name": "X"}) is None
    assert tier_of({"type": "route", "route": "bicycle", "name": "X"}) is None


def test_display_name_and_slug():
    assert display_name({"name": "Trans Swiss Trail", "from": "A", "to": "B"}) == "Trans Swiss Trail: A – B"
    assert display_name({"ref": "50"}) == "Route 50"
    assert display_name({"name": "Via Alpina", "description": "Etappe 3"}) == "Via Alpina (Etappe 3)"
    assert slug("Höhenweg Rigi – Klösterli!") == "hohenweg-rigi-klosterli"


def test_official_figures():
    o = official_figures({"distance": "18", "ascent": "750 m", "duration": "5:30"})
    assert o == {"distance_km": 18.0, "ascent_m": 750.0, "descent_m": None, "duration_h": 5.5}
    assert official_figures({"name": "x"}) is None


def test_canton_contains_and_region():
    sq = Canton("BE", "Bern", (7, 46, 8, 47), [[(7, 46), (8, 46), (8, 47), (7, 47), (7, 46)]])
    assert sq.contains((7.5, 46.5)) and not sq.contains((8.5, 46.5))
    assert region_for("BE", (7.5, 46.6)) == "Berner Oberland"
    assert region_for("BE", (7.5, 46.95)) == "Mittelland"
    assert region_for(None, (7, 48)) == "Ausland/Grenze"


def test_poi_grid_near():
    pois = [Poi("node", i, "hut", 7 + i * 0.1, 46.5, {}) for i in range(10)]
    near = PoiGrid(pois).near([(7.0, 46.5), (7.05, 46.5)])
    assert {p.osm_id for p in near} >= {0}
    assert 9 not in {p.osm_id for p in near}


def test_score_and_select_top():
    from pipeline.catalog import score_route, select_top

    def r(i, tier="osm", region="Wallis", **kw):
        base = {"id": f"r{i}", "tier": tier, "region": region, "distance_km": 10.0, "track": "x",
                "poi_counts": {}, "high_point_m": 1200, "low_point_m": 900, "network": "lwn",
                "wikidata": None, "pt_start": None, "pt_end": None, "sac": "T2"}
        return {**base, **kw}

    plain, scenic = r(1), r(2, wikidata="Q1", poi_counts={"viewpoint": 3}, pt_start="X")
    assert score_route(scenic) > score_route(plain)
    assert score_route(r(3, distance_km=None)) == 0
    routes = [r(0, tier="empfohlen")] + [r(i, region="Tessin" if i < 3 else "Wallis") for i in range(1, 50)]
    out, _stats = select_top(routes, max_routes=10)
    assert len(out) == 10 and out[0]["tier"] == "empfohlen"
    assert sum(1 for x in out if x["region"] == "Tessin") == 2  # regional minimum kept them
