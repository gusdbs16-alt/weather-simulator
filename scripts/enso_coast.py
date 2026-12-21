"""엘니뇨 탭 지도에 겹쳐 그릴 실제 육지와 해안선을 만든다 (web/sims/enso/coast.js 생성용, 평소에는 돌릴 필요 없음).

사용: python scripts/enso_coast.py <자료 폴더> > web/sims/enso/coast.js
자료 폴더에는 Natural Earth 1:50m(공개 자료)의 ne_50m_land.geojson과 ne_50m_coastline.geojson을 둔다
(github.com/nvkelso/natural-earth-vector의 geojson 폴더). shapely가 필요하다.
좌표는 경도(0~360°E)와 위도 [°]로 둔다. 화면은 경도·위도 1°를 지구 반지름 6,371 km의 호 길이로 그린다.
"""
import json, sys
from shapely.geometry import shape, box
from shapely.affinity import translate
from shapely.ops import unary_union

D = sys.argv[1]
B = box(77, -43, 293, 43)          # 화면(80°E~70°W, 40°S~40°N)보다 조금 넓게 자른다


def geoms(f):
    for ft in json.load(open(f))['features']:
        g = shape(ft['geometry'])
        for s in (g, translate(g, 360)):  # 날짜변경선 동쪽은 경도에 360을 더한다
            c = s.intersection(B)
            if not c.is_empty:
                yield c


def flat(cs):
    return [v for lo, la in cs for v in (round(lo, 2), round(la, 2))]


land = unary_union(list(geoms(f'{D}/ne_50m_land.geojson'))).simplify(0.1)
line = unary_union(list(geoms(f'{D}/ne_50m_coastline.geojson'))).simplify(0.1)
P = [flat(p.exterior.coords) for p in getattr(land, 'geoms', [land]) if p.area > 0.05]
L = [flat(l.coords) for l in getattr(line, 'geoms', [line]) if l.length > 0.6]
print('// 실제 육지와 해안선 (Natural Earth 1:50m, 공개 자료). scripts/enso_coast.py가 만든 파일이므로 직접 고치지 않는다\n'
      '// 좌표는 [경도, 위도, 경도, 위도, …] (°, 경도는 0~360°E)\n'
      f'export const land = {json.dumps(P, separators=(",", ":"))};\n'
      f'export const coast = {json.dumps(L, separators=(",", ":"))};')
