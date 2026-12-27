"""엘니뇨 탭의 바다 칸과 닫힌 면을 만든다 (web/sims/enso/basin.js 생성용, 평소에는 돌릴 필요 없음). 규칙은 docs/specs/09b-enso-coast.md '바다 칸과 닫힌 면'.

사용: python scripts/enso_basin.py <자료 폴더> [--half] > web/sims/enso/basin.js
자료 폴더에는 Natural Earth 1:10m(공개 자료)의 ne_10m_bathymetry_K_200.geojson(수심 200 m보다 깊은 곳)을 둔다. shapely가 필요하다.
--half: 간격을 절반으로 한 격자에서 규칙을 다시 적용한다 (C8의 비교만). 지도는 표준 오류로 낸다
"""
import json, math, sys
from shapely.geometry import shape, box, LineString
from shapely.affinity import translate
from shapely.strtree import STRtree

D, HALF = sys.argv[1], '--half' in sys.argv
AE, NX, KM = 6371.0, 400, math.pi / 180 * 6371.0


def rows():
    """줄의 높이 [km], 남쪽부터. y = 0은 두 줄 사이의 면"""
    d = [50.0] * 30
    while sum(d) < 5000:
        d.append(min(d[-1] * 1.05, 150.0))
    return d[::-1] + d


dy, nx = rows(), NX
if HALF:
    dy, nx = [h / 2 for h in dy for _ in (0, 1)], 2 * NX
ny, dx = len(dy), 360 / nx
yf = [-sum(dy) / 2]
for h in dy:
    yf.append(yf[-1] + h)
yf = [y / KM for y in yf]  # 위도 [°]
P = []
for ft in json.load(open(f'{D}/ne_10m_bathymetry_K_200.geojson'))['features']:
    g = shape(ft['geometry']).buffer(0).buffer(0.001)  # 자료의 다각형은 적도 등에서 나뉘어 있고 이음매에 약 10 m의 틈이 있다. 110 m 넓혀 메운다
    for q in getattr(g, 'geoms', [g]):
        P += [q, translate(q, 360)]
# 큰 다각형은 위도 띠로 잘라 두면 빠르다
S = []
for q in P:
    for k in range(-48, 48, 4):
        for m in range(-10, 375, 15):
            c = q.intersection(box(m, k, m + 15, k + 4)) if q.intersects(box(m, k, m + 15, k + 4)) else None
            if c is not None and not c.is_empty:
                S.append(c)
T = STRtree(S)


def deep(c):
    """도형 c에서 200 m보다 깊은 부분의 비 (넓이 또는 길이)"""
    return sum((S[k].intersection(c).area if c.area else S[k].intersection(c).length) for k in T.query(c)) / (c.area or c.length)


sea = [[deep(box(i * dx, yf[j], (i + 1) * dx, yf[j + 1])) >= 0.5 for i in range(nx)] for j in range(ny)]


def is_open(i, j, way):
    n, ok = 20, 0
    for k in range(n):
        s = (k + 0.5) / n
        if way == 'u':
            x, y, w = (i + 1) * dx, yf[j] + s * (yf[j + 1] - yf[j]), 0.15 * dx
            l = LineString([(x - w, y), (x + w, y)])
        else:
            x, y = (i + s) * dx, yf[j + 1]
            l = LineString([(x, y - 0.15 * (yf[j + 1] - yf[j])), (x, y + 0.15 * (yf[j + 2] - yf[j + 1]))])
        ok += deep(l) > 1 - 1e-6
    return ok >= n / 2


cu = {(i, j) for j in range(ny) for i in range(nx) if sea[j][i] and sea[j][(i + 1) % nx] and not is_open(i, j, 'u')}
cv = {(i, j) for j in range(ny - 1) for i in range(nx) if sea[j][i] and sea[j + 1][i] and not is_open(i, j, 'v')}
# 열린 면으로 이어진 바다가 10칸(절반 격자에서는 40칸)보다 작으면 지운다
lab, sizes = {}, []
for j in range(ny):
    for i in range(nx):
        if not sea[j][i] or (i, j) in lab:
            continue
        st, n = [(i, j)], 0
        lab[i, j] = len(sizes)
        while st:
            a, b = st.pop()
            n += 1
            for c, d, shut in ((( a + 1) % nx, b, (a, b) in cu), ((a - 1) % nx, b, ((a - 1) % nx, b) in cu), (a, b + 1, (a, b) in cv), (a, b - 1, (a, b - 1) in cv)):
                if 0 <= d < ny and sea[d][c] and not shut and (c, d) not in lab:
                    lab[c, d] = len(sizes)
                    st.append((c, d))
        sizes.append(n)
small = 40 if HALF else 10
for (i, j), k in lab.items():
    if sizes[k] < small:
        sea[j][i] = False
keep = lambda s, way: sorted([j * nx + i for i, j in s if sea[j][i] and (sea[j][(i + 1) % nx] if way == 'u' else sea[j + 1][i])])
print('이어진 바다의 칸 수', sorted(sizes, reverse=True)[:12], '닫힌 면 u, v', len(keep(cu, 'u')), len(keep(cv, 'v')), file=sys.stderr)
for j in range(ny)[::-1]:
    print(f'{(yf[j] + yf[j + 1]) / 2:6.1f} ' + ''.join(('|' if (i, j) in cu else '_' if (i, j) in cv else '.') if sea[j][i] else '#' for i in range(nx)), file=sys.stderr)
print('// 엘니뇨 해양의 바다 칸과 닫힌 면 (Natural Earth 1:10m 200 m 등심선, 공개 자료). scripts/enso_basin.py가 만든 파일이므로 직접 고치지 않는다\n'
      '// 줄은 남쪽부터, 칸은 경도 0°에서 동쪽으로. sea: 줄마다 육지·대륙붕과 바다가 번갈아 이어지는 칸 수 (첫 수는 육지), cu, cv: 닫힌 동쪽 면과 북쪽 면의 칸 번호 (줄 × 칸 수 + 칸), dy: 줄의 높이 [km]\n'
      f'export const dy = {json.dumps([round(h, 6) for h in dy], separators=(",", ":"))};')


def runs(r):
    o, v, n = [], False, 0
    for c in r:
        if c == v:
            n += 1
        else:
            o.append(n)
            v, n = c, 1
    return o + [n]


print(f'export const sea = {json.dumps([runs(r) for r in sea], separators=(",", ":"))};')
print(f'export const cu = {json.dumps(keep(cu, "u"), separators=(",", ":"))}, cv = {json.dumps(keep(cv, "v"), separators=(",", ":"))};')
