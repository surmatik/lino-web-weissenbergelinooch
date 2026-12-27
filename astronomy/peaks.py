"""Named summits in the local relief, swissNAMES3D 2026, swisstopo."""
from pathlib import Path
from zipfile import ZipFile
from urllib.request import urlretrieve
from io import TextIOWrapper
import csv
import json
import math
from pyproj import Transformer

cache = Path.home()/'.cache/wb-layers'
cache.mkdir(exist_ok=True, parents=True)
archive = cache/'names.zip'
if not archive.exists():
    urlretrieve('https://data.geo.admin.ch/ch.swisstopo.swissnames3d/swissnames3d_2026/swissnames3d_2026_2056.csv.zip', archive)
site = json.loads((Path.home()/'.cache/wb-terrain/skyline.json').read_text())['site']
local = Transformer.from_crs(2056, f"+proj=aeqd +lat_0={site['lat']} +lon_0={site['lon']} +datum=WGS84 +units=m", always_xy=True)
peaks = {}
with ZipFile(archive) as z, z.open('swissNAMES3D_PKT.csv') as data:
    for row in csv.DictReader(TextIOWrapper(data,encoding='utf-8-sig'),delimiter=';'):
        kind = row['OBJEKTART']
        if kind not in ('Alpiner Gipfel','Hauptgipfel','Gipfel'):
            continue
        x,north=local.transform(float(row['E']),float(row['N']))
        if max(abs(x),abs(north))>16450:
            continue
        h=int(row['HOEHE'] or row['Z'])
        d=math.hypot(x,north)
        key=(row['E'],row['N'])
        if key not in peaks or row['NAMEN_TYP']=='Endonym':
            peaks[key]=[row['NAME'],h,round(x),round(-north),round(d),int(kind!='Gipfel')]
out=sorted(peaks.values(),key=lambda p:p[1]+p[5]*180-p[4]*.036,reverse=True)
print(len(out),out[:6])
Path('public/himmel/peaks.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
