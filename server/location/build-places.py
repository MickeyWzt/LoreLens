"""Rebuild the server-only index from Natural Earth's public domain populated places, 1:10m.
Usage: python build-places.py /path/to/ne_10m_populated_places.zip (requires geopandas).
https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_populated_places.zip
"""
import gzip
import json
import sys
from pathlib import Path

import geopandas as gpd

languages = 'en zh ja ko es fr de it pt ru ar'.split()
places = gpd.read_file('zip://' + Path(sys.argv[1]).resolve().as_posix(), encoding='utf-8')
rows = []
for place in places.itertuples():
    names = {lang: getattr(place, 'NAME_' + lang.upper()) for lang in languages}
    name = names['en']
    translations = {k: v for k, v in names.items() if isinstance(v, str) and v and v != name}
    # Conservative search radii for nearby labels only, never administrative boundaries.
    radius = 25 if place.POP_MAX >= 1000000 else 12 if place.POP_MAX >= 100000 else 6
    rows.append([round(place.LATITUDE, 4), round(place.LONGITUDE, 4), radius, name, translations])
content = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode()
Path(__file__).with_name('places.json.gz').write_bytes(gzip.compress(content, mtime=0))
