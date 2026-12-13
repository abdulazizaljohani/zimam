#!/usr/bin/python3
"""Build a compact offline reference layer for Zimam. Requires Python 3 + GDAL/OGR with GEOS."""
from pathlib import Path
from hashlib import sha256
from urllib.request import urlopen
import json
from osgeo import ogr
ogr.UseExceptions()

HERE = Path(__file__).resolve().parent
CHECKSUM = {
    'admin_0_countries': 'ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6',
    'admin_1_states_provinces_lines': '86acd56ce6c0e47f5fa79725591533b5766f26d6ed1437b086f2b8d4028fe456',
    'roads': '880b235383a1e1ccf33f4ea6f82b6755a2ffbce07e3974e412b43e88fe954ae9',
}
bounds = [32,14,58,34]
box = ogr.CreateGeometryFromWkt('POLYGON ((32 14,58 14,58 34,32 34,32 14))')
out = dict(bbox=bounds,land=[],saudi=[],regions=[],roads=[])

def features(name):
    filename = 'ne_10m_' + name + '.zip'
    path = HERE / filename
    if not path.exists():
        with urlopen('https://naturalearth.s3.amazonaws.com/10m_cultural/' + filename, timeout=90) as r:
            data = r.read()
        if sha256(data).hexdigest() != CHECKSUM[name]:
            raise ValueError('Unexpected Natural Earth data for ' + name)
        path.write_bytes(data)
    if sha256(path.read_bytes()).hexdigest() != CHECKSUM[name]:
        raise ValueError('Unexpected file checksum for ' + name)
    dataset = ogr.Open('/vsizip/' + str(path))
    layer = dataset.GetLayer()
    layer.SetSpatialFilterRect(*bounds)
    yield from layer

def parts(g):
    if g.IsEmpty():
        return
    if g.GetGeometryName() in ('POLYGON','LINESTRING'):
        yield g
    else:
        for i in range(g.GetGeometryCount()):
            yield from parts(g.GetGeometryRef(i))

def points(line):
    result = []
    for x, y, *_ in line.GetPoints():
        p = [round(x,4),round(y,4)]
        if not result or p != result[-1]:
            result.append(p)
    return result

for f in features('admin_0_countries'):
    dest = 'saudi' if f['ADM0_A3']=='SAU' else 'land'
    for poly in parts(f.GetGeometryRef().Intersection(box)):
        if poly.GetGeometryName()!='POLYGON' or poly.GetArea() < .001:
            continue
        simple = poly.SimplifyPreserveTopology(.007)
        ring = points(simple.GetGeometryRef(0))
        if len(ring)>=4 and ring[0]==ring[-1]:
            out[dest].append(ring)

for key,name in [('regions','admin_1_states_provinces_lines'), ('roads','roads')]:
    for f in features(name):
        if key=='regions' and f['ADM0_A3']!='SAU':
            continue
        if key=='roads' and f['type'] not in ('Road','Major Highway'):
            continue
        for line in parts(f.GetGeometryRef().Intersection(box)):
            if line.GetGeometryName()!='LINESTRING':
                continue
            path = points(line.Simplify(.003 if key=='roads' else .006))
            if len(path)>1:
                out[key].append(path)

for key in ['land','saudi','regions','roads']:
    rows = out[key]
    print(key,len(rows), sum(map(len,rows)))
    assert rows and all(32<=x<=58 and 14<=y<=34 for row in rows for x,y in row)
script = 'const zoAtlas=' + json.dumps(out,separators=(',',':')) + ';\n'
(HERE/'atlas.js').write_text(script,encoding='utf8')
print('atlas.js',len(script),'bytes')
