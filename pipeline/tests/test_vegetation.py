"""Vegetation tiles (pipeline/vegetation.py): COG reading, encoding, block geometry – offline."""

from __future__ import annotations

import struct
import zlib

from pipeline import vegetation as veg


def _tiff(values: list[float], w: int, h: int, tile: int, origin=(2600000.0, 1200000.0),
          res=10.0, fmt="f", nodata="-9999") -> bytes:
    """Little-endian tiled GeoTIFF, one band, Deflate, written by hand (like a GDAL COG)."""
    code = {"f": (3, 32), "b": (2, 8)}[fmt]
    across, down = -(-w // tile), -(-h // tile)
    tiles = []
    for ty in range(down):
        for tx in range(across):
            px = []
            for j in range(tile):
                for i in range(tile):
                    x, y = tx * tile + i, ty * tile + j
                    px.append(values[y * w + x] if x < w and y < h else 0)
            tiles.append(zlib.compress(struct.pack("<" + fmt * len(px), *px)))
    entries = []  # (tag, type, count, payload bytes)

    def add(tag, typ, vals, f):
        entries.append((tag, typ, len(vals), struct.pack("<" + f * len(vals), *vals)))

    add(256, 3, [w], "H")
    add(257, 3, [h], "H")
    add(258, 3, [code[1]], "H")
    add(259, 3, [8], "H")
    add(277, 3, [1], "H")
    add(322, 3, [tile], "H")
    add(323, 3, [tile], "H")
    offs_at = len(entries)
    add(324, 4, [0] * len(tiles), "I")
    add(325, 4, [len(t) for t in tiles], "I")
    add(339, 3, [code[0]], "H")
    add(33550, 12, [res, res, 0.0], "d")
    add(33922, 12, [0.0, 0.0, 0.0, origin[0], origin[1], 0.0], "d")
    entries.append((42113, 2, len(nodata) + 1, nodata.encode() + b"\0"))
    n = len(entries)
    ifd_size = 2 + n * 12 + 4
    extra_at = 8 + ifd_size
    extra = b""
    layout = []
    for e in entries:
        if len(e[3]) > 4:
            layout.append(extra_at + len(extra))
            extra += e[3] + (b"\0" if len(e[3]) % 2 else b"")
        else:
            layout.append(None)
    data_at = extra_at + len(extra)
    offs = []
    pos = data_at
    for t in tiles:
        offs.append(pos)
        pos += len(t)
    # patch tile offsets
    tag, typ, cnt, _ = entries[offs_at]
    entries[offs_at] = (tag, typ, cnt, struct.pack("<" + "I" * cnt, *offs))
    extra = b""
    for e in entries:
        if len(e[3]) > 4:
            extra += e[3] + (b"\0" if len(e[3]) % 2 else b"")
    out = b"II" + struct.pack("<HI", 42, 8) + struct.pack("<H", n)
    for e, at in zip(entries, layout, strict=True):
        val = struct.pack("<I", at) if at is not None else e[3].ljust(4, b"\0")
        out += struct.pack("<HHI", e[0], e[1], e[2]) + val
    out += struct.pack("<I", 0) + extra + b"".join(tiles)
    return out


def _cog(blob: bytes) -> veg.Cog:
    return veg.Cog("mem://x", get=lambda url, rng: blob[rng[0]:rng[1]]).open()


def test_cog_reads_tiles_by_range_and_georeference():
    w, h = 5, 3
    vals = [float(j * 10 + i) for j in range(h) for i in range(w)]
    vals[7] = -9999.0
    cog = _cog(_tiff(vals, w, h, tile=4))
    lvl = cog.levels[0]
    assert (lvl.width, lvl.height, lvl.res) == (5, 3, 10.0)
    assert cog.origin == (2600000.0, 1200000.0)
    # pixel (col 4, row 2) = 24: east 40–50 m, north 20–30 m below the origin
    assert cog.sample(0, 2600045.0, 1199975.0) == 24.0
    assert cog.sample(0, 2600005.0, 1199995.0) == 0.0
    assert cog.sample(0, 2600025.0, 1199985.0) is None  # nodata
    assert cog.sample(0, 2599999.0, 1199995.0) is None  # outside
    assert cog.sample(0, 2600051.0, 1199995.0) is None


def test_cog_signed_bytes():
    cog = _cog(_tiff([5, 100, -128, 0], 2, 2, tile=2, fmt="b", nodata="-128"))
    assert cog.sample(0, 2600015.0, 1199995.0) == 100.0
    assert cog.sample(0, 2600005.0, 1199985.0) is None


def test_encoding_keeps_no_data_apart():
    assert veg.encode_mix(None) == veg.NODATA
    assert veg.encode_mix(42.4) == 42
    assert veg.encode_mix(-5) == veg.NODATA
    assert veg.encode_height(None) == veg.NODATA
    assert veg.encode_height(0.0) == 0
    assert veg.encode_height(31.3) == 125
    assert veg.encode_height(80.0) == 250  # capped at 62.5 m, never the no-data byte
    assert veg.decode_height(125) == 31.25
    assert veg.encode_cover([None, None]) == 0
    assert veg.encode_cover([10.0, 1.0, None, 4.0]) == 170  # 2 of 3 known samples ≥ 3 m


def test_blocks_are_z13_tiles():
    assert veg.block_of(8.035, 46.615) == (4278, 2894)
    b = veg.blocks_in_bbox(8.0, 46.6, 8.05, 46.62)
    assert (4278, 2894) in b and len(b) == len(set(b))
    # cell centres of a block lie inside the block, west/north edge first
    x0, y0 = veg.merc_of_cell(4278, 2894, 0, 0, (0.0, 0.0))
    x1, y1 = veg.merc_of_cell(4278, 2894, veg.CELLS - 1, veg.CELLS - 1, (1.0, 1.0))
    assert x1 > x0 and y1 < y0
    assert abs((x1 - x0) - 40075016.686 / 2**13) < 1e-3


def test_build_block_without_any_data_is_empty():
    class Nothing:
        missing = False

        def sample(self, level, e, n):
            return None

    assert veg.build_block(4278, 2894, Nothing(), [Nothing()], photo=False) is None


def test_pack_is_one_mbtiles_file(tmp_path):
    """--pack: all blocks of a folder in one MBTiles file (TMS rows), index in the metadata."""
    import json
    import sqlite3

    src = tmp_path / "veg"
    (src / "13" / "4278").mkdir(parents=True)
    (src / "13" / "4278" / "2896.png").write_bytes(b"\x89PNG-a")
    (src / "13" / "4278" / "2896.jpg").write_bytes(b"\xff\xd8-a")
    (src / "13" / "4279").mkdir(parents=True)
    (src / "13" / "4279" / "2896.png").write_bytes(b"\x89PNG-b")  # no photo
    veg.write_index(["4278/2896", "4279/2896", "4280/2896"], src)  # 4280: file missing
    dest = tmp_path / "out" / "veg.mbtiles"
    info = veg.write_pack(src, dest)
    assert info["blocks"] == 2
    assert not dest.with_suffix(".mbtiles.part").exists()
    db = sqlite3.connect(dest)
    meta = dict(db.execute("SELECT name, value FROM metadata"))
    idx = json.loads(meta["json"])
    assert idx["format"] == "wr-veg" and idx["zoom"] == 13
    assert idx["blocks"] == ["4278/2896", "4279/2896"]
    assert "BAFU/WSL" in meta["attribution"] and "swisstopo" in meta["attribution"]
    w, s, e, n = (float(v) for v in meta["bounds"].split(","))
    assert 7.9 < w < e < 8.1 and 46.5 < s < n < 46.6
    row = 2**13 - 1 - 2896
    assert db.execute(
        "SELECT tile_data FROM tiles WHERE zoom_level=13 AND tile_column=4278 AND tile_row=?",
        (row,),
    ).fetchone()[0] == b"\x89PNG-a"
    assert db.execute("SELECT count(*) FROM photos").fetchone()[0] == 1
