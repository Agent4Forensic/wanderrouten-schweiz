"""Baked relief shading (pipeline/shade_tiles.py, DECISIONS Nr. 115)."""

from __future__ import annotations

import numpy as np
import pytest

from pipeline import shade_tiles as S


def test_tile_geometry():
    west, north, size = S.tile_origin(0, 0, 0)
    assert west == pytest.approx(-S.WORLD / 2)
    assert north == pytest.approx(S.WORLD / 2)
    assert size == pytest.approx(S.WORLD)
    # Eiger lies in z12 tile 2139/1447
    assert S.lonlat_to_tile(8.005, 46.577, 12) == (2139, 1447)


def _cone(n=256, px=2.0):
    y, x = np.mgrid[0:n, 0:n].astype("float32")
    return np.maximum(0, 150 - np.hypot(x - n / 2, y - n / 2) * 1.0), px


def test_flat_ground_is_transparent():
    rgba = S.shade(np.full((64, 64), 1200.0, "float32"), 2.0, 15)
    assert rgba.shape == (64, 64, 4)
    assert rgba[..., 3].max() == 0


def test_light_from_north_west():
    h, px = _cone()
    rgba = S.shade(h, px, 15)
    a = rgba[..., 3].astype(int)
    # row/col 0 = north/west: the north-west face of a peak is lit, the south-east face is in shade
    nw = rgba[100, 100]  # north-west of the summit
    se = rgba[156, 156]
    assert nw[3] > 0 and tuple(nw[:3]) == S.LIGHT
    assert se[3] > 0 and tuple(se[:3]) == S.SHADOW
    assert a.max() <= 255


def test_no_data_stays_empty_and_alpha_is_quantised():
    h, px = _cone()
    h[:20, :20] = np.nan
    rgba = S.shade(h, px, 15)
    assert rgba[:20, :20, 3].max() == 0
    import io

    from PIL import Image

    img = Image.open(io.BytesIO(S._webp(rgba)))
    assert img.mode == "RGBA"
    levels = np.unique(np.asarray(img)[..., 3])
    assert len(levels) <= S.ALPHA_LEVELS


def test_mbtiles_roundtrip(tmp_path):
    db = S.open_mbtiles(tmp_path / "t.mbtiles", "t")
    S.store(db, {(3, 2, 1): b"abc"})
    row = db.execute("SELECT tile_row, tile_data FROM tiles").fetchone()
    assert row == (6, b"abc")  # TMS row of XYZ y = 1 at z3
    meta = dict(db.execute("SELECT name, value FROM metadata"))
    assert meta["format"] == "webp" and meta["tile_size"] == "512"
