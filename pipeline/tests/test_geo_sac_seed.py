import pytest
from pyproj import Geod

from pipeline.geo import dist_m, line_length_m, min_dist_to_line_m
from pipeline.sac import max_grade, sac_of
from pipeline.seed import load_seeds


def test_line_length_matches_pyproj_geodesic():
    coords = [(7.4386, 46.9511), (7.4486, 46.9611), (7.4686, 46.9611)]
    lons, lats = zip(*coords)
    assert line_length_m(coords) == pytest.approx(Geod(ellps="WGS84").line_length(lons, lats))


def test_one_degree_latitude_is_about_111_km():
    assert dist_m((7.0, 46.0), (7.0, 47.0)) == pytest.approx(111_170, rel=2e-3)


def test_min_dist_to_line():
    assert min_dist_to_line_m((7.0, 46.0), [(7.0, 46.0), (7.1, 46.0)]) == 0.0


def test_sac_mapping_and_max():
    assert sac_of("demanding_mountain_hiking") == "T3"
    assert sac_of(None) is None
    assert sac_of("unknown") is None
    assert max_grade(["T1", None, "T4", "T2"]) == "T4"
    assert max_grade([None]) is None


def test_seed_file_is_valid():
    seeds = load_seeds()
    assert len(seeds) >= 30
    assert len({s.id for s in seeds}) == len(seeds)
    for s in seeds:
        s.name_re.search("x")  # compiles
