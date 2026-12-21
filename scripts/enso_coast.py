"""엘니뇨 탭 지도에 겹쳐 그릴 실제 육지와 해안선을 만든다 (web/sims/enso/coast.js 생성용, 평소에는 돌릴 필요 없음).

사용: python scripts/enso_coast.py <자료 폴더> > web/sims/enso/coast.js
자료 폴더에는 Natural Earth 1:50m(공개 자료)의 ne_50m_land.geojson과 ne_50m_coastline.geojson을 둔다
(github.com/nvkelso/natural-earth-vector의 geojson 폴더). shapely가 필요하다.
모델의 동쪽 해안(x = 15,000 km)을 남아메리카 해안의 80°W에 맞추고, 경도·위도 1°를 지구 반지름 6,371 km의 호 길이로 바꾼다.
"""
import json, math, sys
from shapely.geometry import shape, box
from shapely.affinity import translate
from shapely.ops import unary_union

D = sys.argv[1]
KM = 6371 * math.pi / 180          # 1°의 길이 (km)
LON0 = 280 - 15000 / KM            # 서쪽 해안의 경도 (°E)
B = box(LON0 - 16, -33, 281, 33)   # 화면(서쪽 해안의 서쪽 1,500 km, 남북 ±3,500 km)보다 조금 넓게 자른다


def geoms(f):
    for ft in json.load(open(f))['features']:
        g = shape(ft['geometry'])
        for s in (g, translate(g, 360)):  # 날짜변경선 동쪽은 경도에 360을 더한다
            c = s.intersection(B)
            if not c.is_empty:
                yield c


def flat(cs):
    return [v for lo, la in cs for v in (round((lo - LON0) * KM / 1000, 3), round(la * KM / 1000, 3))]


land = unary_union(list(geoms(f'{D}/ne_50m_land.geojson'))).simplify(0.04)
line = unary_union(list(geoms(f'{D}/ne_50m_coastline.geojson'))).simplify(0.04)
P = [flat(p.exterior.coords) for p in getattr(land, 'geoms', [land]) if p.area > 0.02]
L = [flat(l.coords) for l in getattr(line, 'geoms', [line]) if l.length > 0.3]
print(f'// 실제 육지와 해안선 (Natural Earth 1:50m, 공개 자료). scripts/enso_coast.py가 만든 파일이므로 직접 고치지 않는다\n'
      f'// 좌표는 [x, y, x, y, …] (천 km): x는 서쪽 해안({LON0:.2f}°E)에서 동쪽으로, y는 적도에서 북쪽으로 잰 거리. 동쪽 해안은 80°W\n'
      f'export const LON0 = {LON0:.4f};\n'
      f'export const land = {json.dumps(P, separators=(",", ":"))};\n'
      f'export const coast = {json.dumps(L, separators=(",", ":"))};')
