"""pipeline/photos.py: selection rules, radius, licence filter – fixed sample answers, no network."""

from pipeline import photos as ph

OBJ = {"kind": "peak", "name": "Eiger", "lon": 8.0053, "lat": 46.5776}


def page(title: str, lon: float, lat: float, *, cats: tuple[str, ...] = (), lic: str = "CC BY-SA 4.0",
         artist: str | None = '<a href="//commons.wikimedia.org/wiki/User:X">Anna Muster</a>',
         width: int = 4000, mime: str = "image/jpeg") -> dict:
    name = title.removeprefix("File:").replace(" ", "_")
    meta = {"LicenseShortName": {"value": lic},
            "LicenseUrl": {"value": "http://creativecommons.org/licenses/by-sa/4.0/"}}
    if artist is not None:
        meta["Artist"] = {"value": artist}
    return {
        "title": title,
        "coordinates": [{"lat": lat, "lon": lon, "primary": True}],
        "categories": [{"title": c} for c in cats],
        "imageinfo": [{
            "mime": mime, "width": width, "height": 3000,
            "thumburl": f"https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/{name}/500px-{name}"
                        "?utm_source=commons.wikimedia.org&utm_campaign=imageinfo",
            "thumbwidth": 500, "thumbheight": 375,
            "descriptionurl": f"https://commons.wikimedia.org/wiki/{title.replace(' ', '_')}",
            "extmetadata": meta,
        }],
    }


# ~111 m per 0.001° latitude
def north(m: float) -> float:
    return OBJ["lat"] + m / 111_195


def test_fold_and_variants():
    assert ph.fold("Muttseehütte") == ph.fold("Muttseehuette") == "muttseehutte"
    assert ph.fold("Le Moléson") == "le moleson"
    assert ph.name_variants("Le Moléson") == ["le moleson", "moleson"]
    assert ph.name_variants("Schwarzhorn / Corn Nair") == [
        "schwarzhorn corn nair", "schwarzhorn", "corn nair"]
    # generic or too short names never match anything
    assert ph.name_variants("Aussichtspunkt") == []
    # elided article: «Pizzo d’Orgnana» is found as «Pizzo Orgnana»
    assert ph.name_match("Pizzo d’Orgnana", "File:Verzasca - Pizzo Orgnana - Swisstopo 1.tif") == "title"
    assert ph.name_variants("Piz") == []
    assert ph.name_variants(None) == []


def test_name_match_title_category_and_words():
    assert ph.name_match("Eiger", "File:Eiger - panoramio (1).jpg") == "title"
    assert ph.name_match("Eiger", "File:Grindelwald 2.jpg", ["Category:Eiger"]) == "category"
    assert ph.name_match("Eiger", "File:Grindelwald 3.jpg", ["Category:Mönch"]) is None
    # whole words only: «Rigi» is not in «Brigitte»
    assert ph.name_match("Rigi", "File:Brigitte am See.jpg") is None
    # long names also without the space
    assert ph.name_match("Muttseehütte", "File:Muttsee Hütte SAC.jpg") == "title"


def test_licence_filter():
    assert ph.license_ok("CC BY-SA 4.0") == "CC BY-SA 4.0"
    assert ph.license_ok("CC BY 2.0") == "CC BY 2.0"
    assert ph.license_ok("CC BY-SA 3.0 de") == "CC BY-SA 3.0 DE"
    assert ph.license_ok("CC0") == "CC0"
    assert ph.license_ok("Public domain") == "Public Domain"
    assert ph.license_ok("Attribution-Swisstopo") == ph.SWISSTOPO_LIC
    for bad in ("CC BY-NC-SA 2.0", "CC BY-ND 4.0", "GFDL", "Attribution", "Fair use", "", None,
                "All rights reserved"):
        assert ph.license_ok(bad) is None, bad


def test_author_and_thumbnail():
    assert ph.clean_artist('<a href="x">Anna &amp; Ben</a>') == "Anna & Ben"
    assert ph.clean_artist("No machine-readable author provided. Elvezio~commonswiki assumed "
                           "(based on copyright claims).") == "Elvezio"
    assert ph.clean_artist("Unknown author") is None
    t = ph.thumb_url("https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg"
                     "?utm_source=commons.wikimedia.org")
    assert t == "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg"
    assert ph.thumb_url("https://example.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg") is None
    assert ph.thumb_url("https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg") is None
    tif = "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/83/E.tif/lossy-page1-500px-E.tif.jpg?x=1"
    assert ph.thumb_url(tif) == ("https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/E.tif/"
                                 "lossy-page1-500px-E.tif.jpg")


def test_photo_record_rejects():
    ok, why = ph.photo_record(page("File:Eiger.jpg", 8.0, 46.6), "commons-geo")
    assert why == "ok" and ok
    assert ok["author"] == "Anna Muster" and ok["license"] == "CC BY-SA 4.0"
    assert ok["license_url"] == "https://creativecommons.org/licenses/by-sa/4.0/"
    assert ok["thumb"].startswith("https://upload.wikimedia.org/") and "?" not in ok["thumb"]
    assert ph.photo_record(page("File:Eiger.jpg", 8, 46, lic="CC BY-NC 2.0"), "x")[1] == \
        "Lizenz nicht offen"
    assert ph.photo_record(page("File:Eiger.jpg", 8, 46, artist=None), "x")[1] == "ohne Urheber"
    # public domain needs no author
    assert ph.photo_record(page("File:Eiger.jpg", 8, 46, artist=None, lic="Public domain"), "x")[0]
    assert ph.photo_record(page("File:Eiger.svg", 8, 46, mime="image/svg+xml"), "x")[0] is None
    assert ph.photo_record(page("File:Eiger Karte.jpg", 8, 46), "x")[1] == "kein Foto (Titel)"
    assert ph.photo_record(page("File:Eiger.jpg", 8, 46, width=400), "x")[1] == "zu klein"


def test_pick_geo_radius_name_and_order():
    lon = OBJ["lon"]
    pages = [
        page("File:Grindelwald 3.jpg", lon, north(20), cats=("Category:Mönch",)),  # wrong name
        page("File:Eiger far.jpg", lon, north(320)),  # outside 300 m
        page("File:Eiger nc.jpg", lon, north(10), lic="CC BY-NC-SA 2.0"),  # not open
        page("File:Grindelwald 2.jpg", lon, north(30), cats=("Category:Eiger",)),  # category
        page("File:Eiger summit.jpg", lon, north(250)),  # title, farther
    ]
    best = ph.pick_geo(OBJ, pages)
    assert best and best["file"] == "Eiger summit.jpg" and best["match"] == "title"
    assert 240 <= best["dist_m"] <= 260
    # without the title match the category match is taken
    best = ph.pick_geo(OBJ, pages[:4])
    assert best and best["file"] == "Grindelwald 2.jpg" and best["match"] == "category"
    # nothing fitting → nothing (no guessing)
    assert ph.pick_geo(OBJ, pages[:3]) is None
    # radius is inclusive up to 300 m
    assert ph.pick_geo(OBJ, [page("File:Eiger edge.jpg", lon, north(299))])
    # quality image wins over a nearer one
    q = page("File:Eiger QI.jpg", lon, north(200), cats=("Category:Quality images",))
    assert ph.pick_geo(OBJ, [page("File:Eiger near.jpg", lon, north(5)), q])["file"] == "Eiger QI.jpg"


def test_p18_and_wikidata_guard():
    ent = {"claims": {
        "P18": [{"rank": "normal", "mainsnak": {"datavalue": {"value": "A.jpg"}}},
                {"rank": "preferred", "mainsnak": {"datavalue": {"value": "B.jpg"}}}],
        "P625": [{"rank": "normal", "mainsnak": {"datavalue": {
            "value": {"latitude": 46.5776, "longitude": 8.0053}}}}],
    }}
    img, pos = ph.p18_of(ent)
    assert img == "B.jpg" and pos == (8.0053, 46.5776)
    assert ph.p18_of({"claims": {}}) == (None, None)
    assert ph.accept_p18(OBJ, pos)
    assert ph.accept_p18(OBJ, None)
    assert not ph.accept_p18(OBJ, (8.0053, 46.60))  # 2.5 km away: wrong link
    assert ph.accept_p18({**OBJ, "kind": "lake"}, (8.0053, 46.60))  # lake centre: not checked


def test_build_output_routes_sorted_only_with_photo():
    objs = {"node/1": {**OBJ, "ele": 3967, "qid": "Q1"}, "node/2": {**OBJ, "name": "X"}}
    photo = {"file": "Eiger.jpg", "source": "wikidata-p18"}
    out = ph.build_output(objs, {"node/1": photo},
                          {"r1": [("node/2", 1.0), ("node/1", 3.456)], "r2": [("node/2", 2.0)]},
                          {"n": 1})
    assert out["format"] == ph.FORMAT and out["thumb_width"] == 500
    assert out["routes"] == {"r1": [["node/1", 3.46]]}
    assert out["objects"][0]["ele"] == 3967 and out["objects"][0]["wikidata"] == "Q1"
    assert ph.parse_ele("3967") == 3967 and ph.parse_ele("2501.5 m") == 2502
    assert ph.parse_ele("ca. 2000") is None


def test_api_offline_cache(tmp_path, monkeypatch):
    api = ph.Api(cache_dir=tmp_path, gap_s=0)
    monkeypatch.setenv("WANDER_OFFLINE", "1")
    try:
        api.get("https://commons.wikimedia.org/w/api.php", {"action": "query"})
    except RuntimeError as e:
        assert "offline" in str(e)
    else:
        raise AssertionError("network must not be used offline")


def test_author_templates_shortened():
    assert ph.clean_artist("Date/heure 15 septembre 2010 16:43 Contributeur Jean-Louis Pitteloud "
                           "Type d'image (licence) collaboratif (CC by-sa) Commentaire …") == \
        "Jean-Louis Pitteloud"
    assert ph.clean_artist("This file was provided to Wikimedia Commons by Roland Zumbühl of "
                           "Picswiss as part of a cooperation project. If the direct …") == \
        "Roland Zumbühl"


def test_swisstopo_archive_photo():
    pg = page("File:Val des Dix - Mont Carré - Swisstopo 361685.tif", 7.4, 46.0,
              lic="Attribution-Swisstopo", mime="image/tiff", artist="Federal Office of Topography")
    pg["imageinfo"][0]["extmetadata"].pop("LicenseUrl")
    rec, why = ph.photo_record(pg, "commons-geo")
    assert why == "ok"
    assert rec["license"] == ph.SWISSTOPO_LIC and rec["license_url"] == ph.SWISSTOPO_TERMS
    assert rec["author"] == "Bundesamt für Landestopografie swisstopo"


def test_author_upload_notes_removed():
    assert ph.clean_artist("Hansueli Krapf This file was uploaded with Commonist .") == "Hansueli Krapf"
    assert ph.clean_artist("X.jpg : Lionel Rich derivative work: Capricorn4049 ( talk )") == \
        "X.jpg : Lionel Rich derivative work: Capricorn4049"
