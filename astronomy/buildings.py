"""Local, untextured swissBUILDINGS3D 3.0 LoD2 mesh in the relief's coordinates."""
import gzip
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
import mapbox_earcut as earcut
from terrain import CACHE, WGS, LV, Geod, download, http, json, np

URL='https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissbuildings3d_3_0/items'
RADIUS=2000
GEOD=Geod(ellps='WGS84')

def tiles():
    r=http.get(URL,params={'bbox':'9.14,46.94,9.23,46.99','limit':100},timeout=40)
    r.raise_for_status()
    selected={}
    for item in sorted(r.json()['features'],key=lambda f:f['id']):
        for key,a in item['assets'].items():
            if '1174-' in key and key.endswith('.citygml.zip'):
                selected[item['id'][-7:]]=a
    assert len(selected)==4
    return [download(a) for a in selected.values()]

def triangulate(poly):
    rings=[]
    for node in poly.findall('.//{*}posList'):
        xyz=np.fromstring(node.text,sep=' ').reshape(-1,3)
        if np.array_equal(xyz[0],xyz[-1]): xyz=xyz[:-1]
        if len(xyz)>=3: rings.append(xyz)
    if not rings: return []
    outside=rings[0]-rings[0][0]
    normal=np.cross(outside,np.roll(outside,-1,axis=0)).sum(axis=0)
    vertices=np.vstack(rings)
    plane=np.delete(vertices,np.argmax(abs(normal)),axis=1)
    ends=np.cumsum([len(r) for r in rings],dtype=np.uint32)
    idx=earcut.triangulate_float64(plane,ends)
    return vertices[idx].reshape(-1,3,3)

def build():
    p=json.loads((CACHE/'skyline.json').read_text())
    site=p['site']
    x,y=LV.transform(site['lon'],site['lat'])
    triangles=[]
    count=0
    for path in tiles():
        with zipfile.ZipFile(path) as archive:
            root=ET.parse(archive.open(next(k for k in archive.namelist() if k.endswith('.gml'))))
        for b in root.findall('.//{*}Building'):
            first=b.find('.//{*}posList')
            if first is None: continue
            u,v=map(float,first.text.split()[:2])
            if np.hypot(u-x,v-y)>RADIUS: continue
            faces=[]
            for kind,name in enumerate(['WallSurface','RoofSurface']):
                for poly in b.findall('.//{*}'+name+'//{*}Polygon'):
                    faces.extend((kind,tri) for tri in triangulate(poly))
            if not faces: continue
            count+=1
            own=np.hypot(u-x,v-y)<22
            triangles.extend(([kind+2*own,*t.flatten()] for kind,t in faces))
    a=np.array(triangles)
    xyz=a[:,1:].reshape(-1,3)
    lon,lat=WGS.transform(xyz[:,0],xyz[:,1])
    az,_,d=GEOD.inv(np.full_like(lon,site['lon']),np.full_like(lat,site['lat']),lon,lat)
    xyz[:,0]=np.sin(np.radians(az))*d
    xyz[:,2]=xyz[:,2]-p['observer']-d*d/14646000
    xyz[:,1]=xyz[:,2]
    xyz[:,2]=-np.cos(np.radians(az))*d
    a[:,1:]=np.round(xyz.reshape(-1,9)*10)
    assert np.isfinite(a).all() and np.abs(a).max()<32767
    assert set(a[:,0])=={0,1,2,3}
    dest=Path('public/himmel/buildings.gz')
    dest.write_bytes(gzip.compress(a.astype('<i2').tobytes(),mtime=0))
    print(count,'buildings',len(a),'triangles',dest.stat().st_size,'bytes')
    print('home bounds',a[a[:,0]>=2,1:].reshape(-1,3).min(0),a[a[:,0]>=2,1:].reshape(-1,3).max(0))

if __name__=='__main__':
    build()
