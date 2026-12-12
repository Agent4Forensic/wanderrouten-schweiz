"""Download the Geofabrik Switzerland extract once and verify its MD5 (``python -m pipeline.fetch_osm``)."""

from __future__ import annotations

import hashlib
import sys

from .config import OSM_DIR, PBF_FILE, PBF_URL, USER_AGENT


def fetch(force: bool = False) -> None:
    import requests

    OSM_DIR.mkdir(parents=True, exist_ok=True)
    md5_file = PBF_FILE.with_name(PBF_FILE.name + ".md5")
    if PBF_FILE.exists() and not force:
        print(f"vorhanden: {PBF_FILE} (mit --force neu laden)")
        return
    headers = {"User-Agent": USER_AGENT}
    expected = requests.get(PBF_URL + ".md5", headers=headers, timeout=60).text.split()[0]
    part = PBF_FILE.with_suffix(".part")
    h = hashlib.md5()
    with requests.get(PBF_URL, headers=headers, stream=True, timeout=120) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
                h.update(chunk)
    if h.hexdigest() != expected:
        part.unlink()
        sys.exit("MD5 stimmt nicht – Download verworfen")
    part.replace(PBF_FILE)
    md5_file.write_text(f"{expected}  {PBF_FILE.name}\n")
    print(f"geladen: {PBF_FILE} (md5 {expected})")


if __name__ == "__main__":
    fetch(force="--force" in sys.argv)
