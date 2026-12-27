"""Export a true-north local metric mesh. All coordinates are offsets from the observer."""
from terrain import CACHE, LV, Geod, np, rasterio, json, Path
from collections import defaultdict
from gzip import compress

def build():
    p=json.loads((CACHE/'skyline.json').read_text())
    site=p['site']
    t=np.linspace(-1,1,641)
    axis=15600*t**3+900*t
    east,south=np.meshgrid(axis,axis)
    d=np.hypot(east,south)
    lon,lat,_=Geod(ellps='WGS84').fwd(np.full(d.shape,site['lon']),np.full(d.shape,site['lat']),
                                    np.degrees(np.arctan2(east,-south)),d)
    x,y=LV.transform(lon,lat)
    groups=defaultdict(list)
    for i,(u,v) in enumerate(zip((x.ravel()//1000).astype(int),(y.ravel()//1000).astype(int))):
        groups[f'{u}-{v}'].append(i)
    def layer(files):
        z=np.full(d.size,np.nan,np.float32)
        for name in files:
            ids=groups.get(name.split('_')[2])
            if ids:
                with rasterio.open(CACHE/name) as s:
                    r=s.res[0]
                    rows=((s.bounds.top-y.ravel()[ids])/r).astype(int)
                    cols=((x.ravel()[ids]-s.bounds.left)/r).astype(int)
                    z[ids]=s.read(1,masked=True).filled(np.nan)[rows,cols]
        return z.reshape(d.shape)
    ground=layer(p['tiles'])
    assert np.isfinite(ground).all()
    canopy=np.clip(np.nan_to_num(layer(p['surfaces'])-ground),0,50)
    canopy[(d<50)|(canopy<3)]=0
    # Blend the sub-grid offset at the camera into the measured height of the house.
    ground+=(site['elevation']-ground[320,320])*np.clip(1-d/20,0,1)
    h=np.asarray(p['horizon'])
    skyline=np.column_stack((h[:,0]*100,h[:,1],h[:,2]*10,np.array(p['terrain'])*100))
    raw=(axis.astype('<f4').tobytes()+np.round(ground*10).astype('<u2').tobytes()+
         np.round(canopy).astype('u1').tobytes()+np.round(skyline).astype('<u2').tobytes())
    dest=Path('public/himmel/relief.bin')
    dest.write_bytes(compress(raw,compresslevel=7,mtime=0))
    print(ground.min(),ground.max(),canopy.max(),dest.stat().st_size)
if __name__=='__main__':
    build()
