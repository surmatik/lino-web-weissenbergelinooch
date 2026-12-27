"""Offline build of a roof-free, vegetation-aware horizon at the house."""
import json
import hashlib
import sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from terrain import CACHE, LV, WGS, Geod, angle, sample, download, http, np, rasterio

STEP = 0.05
GEOD = Geod(ellps="WGS84")
ROOT = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swisssurface3d"
NEAR = 50
INNER = 5000


def ray(site, az, d):
    k = np.arange(0, site["radius"]+250, 250, dtype=float)
    lon, lat, _ = GEOD.fwd(np.full(k.size, site["lon"]), np.full(k.size, site["lat"]),
                           np.full(k.size, az), k)
    x, y = LV.transform(lon, lat)
    return np.interp(d, k, x), np.interp(d, k, y)


def cell(x, y):
    return (x//1000).astype(int)*10000+(y//1000).astype(int)


def terrain(base):
    site = base["site"]
    x, y = LV.transform(site["lon"], site["lat"])
    r = site["radius"]
    west, north = int(x//2000)*2000-r-2000, int(y//2000)*2000+r+4000
    grid = np.full((r+4000, r+4000), np.nan, np.float32)
    for name in base["tiles"]:
        with rasterio.open(CACHE/name) as src:
            i, j = round((north-src.bounds.top)/2), round((src.bounds.left-west)/2)
            grid[i:i+src.height, j:j+src.width] = src.read(1, masked=True).filled(np.nan)
    d = np.arange(1, r+1, dtype=float)
    keys = set()
    result = []
    for az in np.arange(round(360/STEP))*STEP:
        xs, ys = ray(site, az, d)
        z = sample(grid, (xs-west)/2-.5, (north-ys)/2-.5)
        if not np.isfinite(z).all():
            raise ValueError("Missing terrain")
        a = angle(z, base["observer"], d)
        i = int(a.argmax())
        result.append([round(float(a[i]), 6), i+1, round(float(z[i]), 2)])
        # Only fetch remote tiles that could clear this ridge even with a 70 m canopy.
        m = (d > INNER-5) & (angle(z+70, base["observer"], d) >= a[i])
        keys.update(np.unique(cell(xs[m], ys[m])).tolist())
    return dict(horizon=result, keys=sorted(keys))


def prepare(base, path):
    data = terrain(base)
    data["base"] = base["signature"]
    path.write_text(json.dumps(data))
    print("Far tiles", len(data["keys"]))


if __name__ == "__main__" and sys.argv[1] == "prepare":
    prepare(json.loads((CACHE/"profile.json").read_text()), CACHE/"ridge.json")


def tile(key):
    e, n = divmod(key, 10000)
    x,y = WGS.transform(e*1000+500,n*1000+500)
    url = ROOT + "-raster" + "/items"
    resp = http.get(url, params={"bbox":f"{x-.0001},{y-.0001},{x+.0001},{y+.0001}"}, timeout=35)
    resp.raise_for_status()
    suffix = "_0.5_2056_5728.tif"
    candidates = [(item["id"], a) for item in resp.json()["features"]
                  if item["id"].endswith(f"_{e}-{n}")
                  for name,a in item["assets"].items() if name.endswith(suffix)]
    if not candidates:
        raise ValueError(f"No surface data {key}")
    return download(max(candidates)[1])


def files(base, ridge):
    site = base["site"]
    x,y = LV.transform(site["lon"],site["lat"])
    keys=set(ridge["keys"])
    for e in range(int(x//1000)-6,int(x//1000)+7):
        for n in range(int(y//1000)-6,int(y//1000)+7):
            if np.hypot(max(abs(x-e*1000-500)-500,0),max(abs(y-n*1000-500)-500,0)) <= INNER+10:
                keys.add(e*10000+n)
    with ThreadPoolExecutor(5) as pool:
        return list(pool.map(tile,sorted(keys)))


def build(base, ridge, tiles, target):
    if ridge["base"] != base["signature"]:
        raise ValueError("Stale terrain profile")
    site = base["site"]
    x,y = LV.transform(site["lon"],site["lat"])
    keys = [int(p.name.split('_')[2].replace('-','')) for p in tiles]
    if not set(ridge["keys"]).issubset(keys):
        raise ValueError("Incomplete distant skyline")
    es, ns = zip(*(divmod(k,10000) for k in keys))
    west,north = min(es)*1000,(max(ns)+1)*1000
    grid=np.zeros(((max(ns)-min(ns)+1)*2000,(max(es)-min(es)+1)*2000),np.float32)
    for path in tiles:
        with rasterio.open(path) as src:
            if src.crs.to_epsg()!=2056 or src.res!=(.5,.5):
                raise ValueError(path)
            i,j=round((north-src.bounds.top)*2),round((src.bounds.left-west)*2)
            grid[i:i+2000,j:j+2000]=src.read(1,masked=True).filled(0)
    d=np.r_[np.arange(NEAR,INNER,.25),np.arange(INNER,site["radius"]+.1,.5)]
    result=[]
    for idx,ground in enumerate(ridge["horizon"]):
        xs,ys=ray(site,idx*STEP,d)
        rows=((north-ys)*2).astype(int)
        cols=((xs-west)*2).astype(int)
        mask=(rows>=0)&(rows<grid.shape[0])&(cols>=0)&(cols<grid.shape[1])
        z=grid[rows[mask],cols[mask]]
        dist=d[mask]
        if np.any((dist<INNER)&(z==0)):
            raise ValueError(f"Missing surface at {idx*STEP}")
        a=angle(z,base['observer'],dist)
        i=int(a.argmax())
        result.append([round(float(a[i]),6),float(dist[i]),round(float(z[i]),2)] if a[i]>ground[0] else ground)
    info=dict(base,terrain=[v[0] for v in ridge["horizon"]],horizon=result,
              source="swissALTI3D + swissSURFACE3D Raster",
              surfaces=[t.name for t in tiles],surface_min_distance=NEAR)
    info["signature"]=hashlib.sha256(json.dumps(info).encode()).hexdigest()
    temp=target.with_suffix(".tmp")
    temp.write_text(json.dumps(info,allow_nan=False))
    temp.replace(target)


if __name__=="__main__" and sys.argv[1]=="build":
    base=json.loads((CACHE/"profile.json").read_text())
    ridge=json.loads((CACHE/"ridge.json").read_text())
    build(base,ridge,files(base,ridge),CACHE/"skyline.json")
