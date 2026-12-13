"""Huts, inns and restaurants (pipeline/huts.py): categories only from tags, nothing invented."""

from __future__ import annotations

from pipeline import huts


def _net(lon=8.0, lat=46.5, z=2000.0):
    # a short signed trail line through (lon, lat)
    return huts.NetIndex([[(lon - 0.001, lat, z), (lon + 0.001, lat, z)]])


def _item(lon=8.0, lat=46.5, oid="n1", **tags):
    return {"id": oid, "lon": lon, "lat": lat, "t": tags}


def test_classify_categories():
    assert huts.classify({"tourism": "alpine_hut"}) == ("stay", "alpine_hut")
    assert huts.classify({"tourism": "hotel", "amenity": "restaurant"}) == ("stay", "hotel")
    assert huts.classify({"tourism": "wilderness_hut"}) == ("bare", "wilderness_hut")
    assert huts.classify({"amenity": "shelter", "shelter_type": "basic_hut"}) == ("bare", "basic_hut")
    assert huts.classify({"amenity": "shelter", "shelter_type": "picnic_shelter"}) is None
    assert huts.classify({"amenity": "restaurant"}) == ("food", "restaurant")
    assert huts.classify({"tourism": "chalet"}) is None
    assert huts.classify({"building": "house"}) is None


def test_food_state_from_tags_only():
    assert huts.food_state("stay", "alpine_hut", {}) == "hut"
    assert huts.food_state("stay", "alpine_hut", {"food": "no"}) == "no"
    assert huts.food_state("stay", "hotel", {}) == "unknown"
    assert huts.food_state("stay", "hotel", {"amenity": "restaurant"}) == "yes"
    assert huts.food_state("stay", "guest_house", {"breakfast": "yes"}) == "breakfast"
    assert huts.food_state("bare", "wilderness_hut", {}) == "no"
    assert huts.food_state("food", "cafe", {}) == "yes"


def test_record_network_rules():
    net = _net()
    # hotel 500 m off the network: left out; hut far away: kept
    far = 8.0 + 500 / 76_000
    assert huts.record(_item(lon=far, lat=46.505, tourism="hotel"), net) is None
    assert huts.record(_item(lon=far, lat=46.505, tourism="alpine_hut"), net) is not None
    # fast food: only in the mountains
    assert huts.record(_item(amenity="fast_food"), _net(z=500.0)) is None
    assert huts.record(_item(amenity="fast_food"), _net(z=1800.0)) is not None


def test_record_fields_and_heights():
    r = huts.record(_item(tourism="alpine_hut", name="Testhütte", ele="2393", capacity="28",
                          **{"capacity:winter_room": "12", "opening_hours": "Jun-Sep"}), _net())
    assert r is not None
    assert (r["c"], r["t"], r["n"], r["e"], r["cap"], r["win"], r["f"], r["oh"]) == (
        "stay", "alpine_hut", "Testhütte", 2393, 28, 12, "hut", "Jun-Sep")
    assert "ez" not in r
    # no OSM ele: the network height next to it, as its own field
    r2 = huts.record(_item(amenity="restaurant", name="Beizli"), _net(z=1500.4))
    assert r2 is not None and "e" not in r2 and r2["ez"] == 1500
    # capacity not a number: not shown
    r3 = huts.record(_item(tourism="alpine_hut", capacity="ca. 30"), _net())
    assert r3 is not None and "cap" not in r3
    r4 = huts.record(_item(tourism="wilderness_hut", access="private"), _net())
    assert r4 is not None and r4["priv"] == 1 and r4["f"] == "no"


def test_merge_restaurant_into_hut():
    net = _net()
    hut = huts.record(_item(oid="w5", tourism="alpine_hut", name="Testhütte"), net)
    rest = huts.record(_item(lon=8.0002, oid="n6", amenity="restaurant", name="Testhütte",
                             opening_hours="Mo-Su 08:00-18:00"), net)
    other = huts.record(_item(lon=8.0003, oid="n7", amenity="restaurant", name="Anderes"), net)
    out = huts.merge_same([rest, hut, other])
    assert [r["id"] for r in out] == ["w5", "n7"]
    assert out[0]["f"] == "yes" and out[0]["oh"] == "Mo-Su 08:00-18:00"


def test_bivouac_keeps_neighbouring_restaurant():
    net = _net()
    biv = huts.record(_item(oid="n1", tourism="wilderness_hut", name="Alp"), net)
    rest = huts.record(_item(lon=8.0002, oid="n2", amenity="restaurant", name="Alp"), net)
    assert len(huts.merge_same([biv, rest])) == 2
