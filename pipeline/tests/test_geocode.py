import json
from pathlib import Path

import pytest

from pipeline import geocode
from pipeline.geocode import Place, choose_combo, label_matches, norm, parse_query

FIX = Path(__file__).parent / "fixtures"


def _fixture(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))["body"]


def place(label, lat, lon):
    return Place("q", label, lat, lon, "gazetteer", "2026-12-12", "u")


def test_norm_folds_accents_and_saint():
    assert norm("Saint-Saphorin (Lavaux)") == "st saphorin lavaux"
    assert norm("Hohtürli") == "hohturli"


def test_parse_query():
    assert parse_query("Gipfel: Klingenstock") == ("Gipfel", "Klingenstock")
    assert parse_query("Rigi Kaltbad") == (None, "Rigi Kaltbad")


def test_label_must_contain_name_in_object_part():
    assert label_matches("Ort S-chanf (GR) - S-chanf", "S-chanf", "Ort")
    assert not label_matches("Ort Varusch (GR) - S-chanf", "S-chanf", None)
    assert not label_matches("Abwasserreinigungsareal Lutry (VD) - Lutry", "Lutry", None)
    assert not label_matches("Sesselbahn Klingenstock (SZ)", "Klingenstock", "Gipfel")


def test_fuzzy_hits_are_rejected(monkeypatch):
    """Recorded swisstopo answer for 'Bachalpsee' contains only fuzzy look-alikes."""
    monkeypatch.setattr(geocode, "cached_get_json", lambda u, p: (_fixture("search_bachalpsee.json"), "2026-12-12"))
    assert geocode.candidates("Bachalpsee") == []


def test_kind_selects_summit(monkeypatch):
    monkeypatch.setattr(geocode, "cached_get_json", lambda u, p: (_fixture("search_klingenstock.json"), "2026-12-12"))
    hits = geocode.candidates("Gipfel: Klingenstock")
    assert [h.label for h in hits] == ["Gipfel Klingenstock (SZ) - Morschach"]


def test_choose_combo_keeps_places_of_one_route_together():
    start = [place("A far", 47.5, 9.0), place("A near", 46.50, 7.50)]
    end = [place("B", 46.51, 7.51), place("B far", 47.5, 9.01)]
    # Both pairs are compact (~1 km); the top-ranked start hit wins and pulls its neighbour.
    combo = choose_combo([start, end])
    assert combo[0].label == "A far" and combo[1].label == "B far"
    # A single start hit: the end hit near it beats the top-ranked one 150 km away.
    combo = choose_combo([[place("A", 46.50, 7.50)], end])
    assert combo[1].label == "B"


def test_choose_combo_handles_missing():
    assert choose_combo([[], [place("B", 46.5, 7.5)]])[0] is None


def test_offline_cache_miss_raises(tmp_path):
    from pipeline.http_cache import OfflineCacheMiss, cached_get_json

    with pytest.raises(OfflineCacheMiss):
        cached_get_json("https://example.invalid", {"a": 1}, cache_dir=tmp_path)
