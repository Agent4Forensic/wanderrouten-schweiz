"""Pipeline tests run fully offline: no network, no OSM extract."""

import os

os.environ["WANDER_OFFLINE"] = "1"
