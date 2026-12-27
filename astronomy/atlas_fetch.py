import os, shutil, urllib.request
from pathlib import Path
cache=Path.home()/'.cache/wb-layers'
cache.mkdir(exist_ok=True,parents=True)
os.chdir(cache)
url='https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/239/hip_main&-out=HIP,RAICRS,DEICRS,Vmag,B-V,pmRA,pmDE&Vmag=%3C6.5&-out.max=12000'
if not Path('us.tsv').exists():
    urllib.request.urlretrieve(url,'us.tsv')
from remotezip import RemoteZip
with RemoteZip("https://data.geo.admin.ch/ch.swisstopo.swisstlm3d/swisstlm3d_2026-02/swisstlm3d_2026-02_2056_5728.shp.zip") as z:

 for a in z.infolist():
  f=a.filename.split('_TLM_')[-1]
  stem,ext=os.path.splitext(f)
  if stem in ('FLIESSGEWAESSER','STEHENDES_GEWAESSER','STRASSE') and ext in ('.dbf','.shp','.shx') and not (os.path.exists(f) and os.stat(f).st_size==a.file_size):
   print(f,a.compress_size,flush=True)
   with z.open(a) as src,open(f,'wb') as out:shutil.copyfileobj(src,out,2**20)
