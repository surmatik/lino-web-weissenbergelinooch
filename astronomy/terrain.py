"""Build a true-north skyline from versioned swissALTI3D 2 m tiles."""
import hashlib
import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import requests
from pyproj import Geod, Transformer
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

CACHE = Path.home() / ".cache/wb-terrain"
STAC = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items"
LV = Transformer.from_crs(4326, 2056, always_xy=True)
WGS = Transformer.from_crs(2056, 4326, always_xy=True)
EARTH = 6371000 / (1 - 0.13)
http = requests.Session()
http.mount("https://", HTTPAdapter(max_retries=Retry(total=4, backoff_factor=1, status_forcelist=[429, 500, 502, 503, 504])))


def catalog(x, y, radius):
    box = WGS.transform_bounds(x-radius-20, y-radius-20, x+radius+20, y+radius+20)
    url = STAC + "?limit=100&bbox=" + ",".join(map(str, box))
    tiles = {}
    while url:
        response = http.get(url, timeout=45)
        response.raise_for_status()
        page = response.json()
        for item in page["features"]:
            for name, asset in item["assets"].items():
                if not name.endswith("_2_2056_5728.tif"):
                    continue
                year, key = name.split("_")[1:3]
                east, north = [int(k)*1000 for k in key.split("-")]
                if math.hypot(max(abs(x-east-500)-500, 0), max(abs(y-north-500)-500, 0)) > radius+10:
                    continue
                if key not in tiles or year > tiles[key][0]:
                    tiles[key] = (year, asset)
        url = next((link["href"] for link in page["links"] if link["rel"] == "next"), None)
    return [asset for _, asset in sorted(tiles.values(), key=lambda pair: pair[1]["href"])]


def download(asset):
    checksum = asset["file:checksum"].lower()
    assert checksum.startswith("1220")
    tile = CACHE / Path(asset["href"]).name
    if not tile.exists() or hashlib.sha256(tile.read_bytes()).hexdigest() != checksum[4:]:
        response = http.get(asset["href"], timeout=45)
        response.raise_for_status()
        if hashlib.sha256(response.content).hexdigest() != checksum[4:]:
            raise ValueError(f"Corrupt tile {tile.name}")
        temp = tile.with_suffix(".part")
        temp.write_bytes(response.content)
        temp.replace(tile)
    return tile


def fetch(lon, lat, radius):
    CACHE.mkdir(parents=True, exist_ok=True)
    x, y = LV.transform(lon, lat)
    assets = catalog(x, y, radius)
    print("Tiles", len(assets), flush=True)
    with ThreadPoolExecutor(6) as pool:
        tiles = list(pool.map(download, assets))
    return tiles, assets


def sample(grid, col, row):
    ix, iy = np.floor(col).astype(int), np.floor(row).astype(int)
    dx, dy = col-ix, row-iy
    return ((1-dy)*((1-dx)*grid[iy, ix]+dx*grid[iy, ix+1])
            + dy*((1-dx)*grid[iy+1, ix]+dx*grid[iy+1, ix+1]))


def angle(height, observer, distance):
    return np.degrees(np.arctan2(height-observer-distance**2/(2*EARTH), distance))


def profile(site, target):
    lon, lat = site["lon"], site["lat"]
    radius = site.get("radius", 16000)
    eye = site.get("eye", 1.7)
    tiles, assets = fetch(lon, lat, radius)
    signature = hashlib.sha256(json.dumps([site, assets, 1], sort_keys=True).encode()).hexdigest()
    if target.exists() and json.loads(target.read_text())["signature"] == signature:
        return
    west, north = math.inf, -math.inf
    for path in tiles:
        with rasterio.open(path) as src:
            west, north = min(west, src.bounds.left), max(north, src.bounds.top)
    size = radius + 1600
    grid = np.full((size, size), np.nan, dtype=np.float32)
    for path in tiles:
        with rasterio.open(path) as src:
            assert src.crs.to_epsg() == 2056 and src.res == (2, 2)
            i, j = round((north-src.bounds.top)/2), round((src.bounds.left-west)/2)
            grid[i:i+src.height, j:j+src.width] = src.read(1, masked=True).filled(np.nan)
    x, y = LV.transform(lon, lat)
    ground = float(sample(grid, (x-west)/2-.5, (north-y)/2-.5))
    observer = site.get("elevation", ground) + eye
    geod = Geod(ellps="WGS84")
    distances = np.arange(1, radius+1, dtype=float)
    knots = np.arange(0, radius+250, 250)
    result = []
    for az in np.arange(3600)/10:
        lons, lats, _ = geod.fwd(np.full(len(knots), lon), np.full(len(knots), lat),
                                 np.full(len(knots), az), knots)
        xs, ys = LV.transform(lons, lats)
        heights = sample(grid, (np.interp(distances, knots, xs)-west)/2-.5,
                         (north-np.interp(distances, knots, ys))/2-.5)
        if not np.all(np.isfinite(heights)) or not math.isfinite(observer):
            raise ValueError(f"Missing terrain at azimuth {az}°")
        angles = angle(heights, observer, distances)
        index = int(np.argmax(angles))
        result.append([round(float(angles[index]), 5), index+1, round(float(heights[index]), 2)])
    data = dict(site=site, signature=signature, ground=ground, observer=observer, radius=radius,
                source="swissALTI3D 2 m", tiles=[p.name for p in tiles], horizon=result)
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(data, allow_nan=False))
    temp.replace(target)
    print("Ground", ground, "azimuth 72.3", result[723], "minimum", min(result))


if __name__ == "__main__":
    profile(json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]))
