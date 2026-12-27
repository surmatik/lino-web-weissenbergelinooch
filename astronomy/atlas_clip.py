from pathlib import Path
import os
os.chdir(Path.home()/'.cache/wb-layers')
import shapefile as sf, json, collections
for f in ['STEHENDES_GEWAESSER','FLIESSGEWAESSER','STRASSE']:
 r=sf.Reader(f+'.shp',encodingErrors='replace')
 print(f,r.shapeTypeName,flush=True)
 out=[]
 for s in r.iterShapes(bbox=[2715000,1185000,2751000,1221000]):
  rec=r.record(s.oid).as_dict()
  out.append((rec['OBJEKTART'],rec.get('WANDERWEGE'),rec.get('KUNSTBAUTE',rec.get('VERLAUF')),s.__geo_interface__))
 json.dump(out,open(f+'.json','w'))
 for i in range(3):print(collections.Counter(v[i] for v in out),flush=True)
