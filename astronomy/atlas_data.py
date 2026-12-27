"""Export swisstopo swissTLM3D (2026-02) and ESA Hipparcos (I/239) for /himmel."""
from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import polygonize
from shapely import get_coordinates

cache=Path.home()/'.cache/wb-layers'
dest=Path('public/himmel')
site=json.loads((Path.home()/'.cache/wb-terrain/skyline.json').read_text())['site']
projection=Transformer.from_crs(2056,f"+proj=aeqd +lat_0={site['lat']} +lon_0={site['lon']} +datum=WGS84 +units=m",always_xy=True)
size=6144
im=[Image.new('L',(size,size)) for _ in range(3)]
pens=[ImageDraw.Draw(m) for m in im]
def coords(lines):
    points=get_coordinates(lines)
    east,north=projection.transform(points[:,0],points[:,1])
    xy=np.array([east,-north]).T
    return np.rint((1+np.arcsinh(xy/1350)/np.arcsinh(16500/1350))*(size/2)-.5).astype(int)
def paint(lines,channels,width):
    for line in getattr(lines,'geoms',[lines]):
        pix=coords(line)
        for i in channels:
            pens[i].line(pix.flatten().tolist(),fill=255,width=width*2-1,joint="curve")
lakes=[]
for key in ['STEHENDES_GEWAESSER','FLIESSGEWAESSER','STRASSE']:
    for kind,route,feature,geom in json.loads((cache/(key+'.json')).read_text()):
        if key=='STEHENDES_GEWAESSER':
            lakes.append(shape(geom))
        elif key=='FLIESSGEWAESSER':
            if kind=='Fliessgewaesser' and feature in ('Oberirdisch','Wasserfall','Bruecke'):
                paint(shape(geom),[2],2)
        elif feature not in ('Tunnel','Unterfuehrung','Unterfuehrung mit Treppe'):
            if 'Strasse' in kind or kind in ('Autobahn','Autostrasse','Dienstzufahrt','Zufahrt','Ausfahrt','Einfahrt'):
                paint(shape(geom),[0],3)
            if route in ('Wanderweg','Bergwanderweg','Alpinwanderweg'):
                paint(shape(geom),[1],2)
for poly in polygonize(lakes):
    pens[2].polygon(coords(poly.exterior).flatten().tolist(),fill=255)
    for hole in poly.interiors:pens[2].polygon(coords(hole).flatten().tolist(),fill=0)
for line in lakes:paint(line,[2],1)
print('RGB pixels', [m.histogram()[255] for m in im])
Image.merge('RGB',[m.resize((3072,3072),Image.Resampling.LANCZOS).point(lambda x:85*round(x/85)) for m in im]).save(dest/'swiss.png',optimize=True)
stars=[]
for row in (cache/'us.tsv').read_text().splitlines():
    v=row.split('\t')
    if len(v)!=7 or not v[0].strip().isdigit() or not v[1].strip() or not v[2].strip():continue
    stars.append([float(a.strip() or b) for a,b in zip(v[1:],[0,0,0,.55,0,0])])
assert len(stars)==8785, 'Check Hipparcos response'
print(len(stars),'stars')
np.asarray(stars,dtype='<f4').tofile(dest/'hip.bin')
