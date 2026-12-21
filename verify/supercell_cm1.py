"""CM1 출력에서 명세 11의 진단량을 5분마다 뽑는다. 사용: python verify/supercell_cm1.py <cm1out.nc> → 표준 출력에 JSON (행 목록)

정의는 web/sims/supercell/physics.js의 diagnose와 같다. 셀 중심의 w와 ζ = ∂v/∂x − ∂u/∂y (중앙 차분, 2Δ), 좌우 주기.
UH는 w > 0인 셀만 적분한다 (명세 11 초안 5).
"""
import json, sys
import numpy as np
import netCDF4 as nc

d = nc.Dataset(sys.argv[1])
km = lambda v: np.asarray(d[v][:], float).ravel() * (1000.0 if getattr(d[v], 'units', '') == 'km' else 1.0)
t, x, y, z = np.asarray(d['time'][:], float), km('xh'), km('yh'), km('zh')
dx, dz = x[1] - x[0], z[1] - z[0]
mid, uhk = (z > 3e3) & (z < 6e3), (z > 2e3) & (z < 5e3)
cen = lambda name, n: np.asarray(d[name][n], float)


def smooth(a):  # 5 × 5 km 평균 (주기)
    return sum(np.roll(np.roll(a, i, 0), j, 1) for i in range(-2, 3) for j in range(-2, 3)) / 25


def at(a):
    j, i = np.unravel_index(a.argmax(), a.shape)
    return [float(x[i]), float(y[j])]


def cells(a, sign, half=False):
    """세포 (physics.js의 cells와 같음): sign·UH_s ≥ 50인 곳을 강한 순서로, 앞서 고른 곳에서 8 km 이상 떨어진 것만 최대 4개. half면 sign = +1은 y < 0, −1은 y > 0"""
    L = len(x) * dx
    per = lambda q: min(abs(q) % L, L - abs(q) % L)
    v = sign * a
    if half:
        v = np.where((sign * y < 0)[:, None], v, -np.inf)
    got = []
    for idx in np.argsort(-v, axis=None, kind='stable'):
        j, i = np.unravel_index(idx, v.shape)
        if v[j, i] < 50 or len(got) == 4:
            break
        if all(np.hypot(per(h[0] - x[i]), per(h[1] - y[j])) >= 8000 for h in got):
            got.append([float(x[i]), float(y[j]), float(a[j, i])])
    return got


rows = []
for n in range(len(t)):
    w = cen('winterp', n)
    u, v = (cen('uinterp', n), cen('vinterp', n)) if 'uinterp' in d.variables else (0.5 * (cen('u', n)[:, :, 1:] + cen('u', n)[:, :, :-1]), 0.5 * (cen('v', n)[:, 1:, :] + cen('v', n)[:, :-1, :]))
    ze = (np.roll(v, -1, 2) - np.roll(v, 1, 2) - np.roll(u, -1, 1) + np.roll(u, 1, 1)) / (2 * dx)
    uh = (np.maximum(w, 0) * ze)[uhk].sum(0) * dz  # 상승류 헬리시티: w > 0인 셀만
    uha = (w * ze)[uhk].sum(0) * dz  # 비교용: 하강류까지 넣은 값
    m = w[mid] > 5
    a, b = w[mid][m], ze[mid][m]
    r = dict(t=round(float(t[n])), wmax=float(w.max()), wmin=float(w.min()), rain=float(np.asarray(d['rain'][n], float).sum() * 10 * dx * dx),
             zmax=float(ze[mid].max()), zmin=float(ze[mid].min()), uhmax=float(uh.max()), uhmin=float(uh.min()), uhamax=float(uha.max()), uhamin=float(uha.min()), n=int(m.sum()))
    s = smooth(uh)
    r['cyc'], r['anti'] = at(s), at(-s)
    r['scyc'], r['santi'] = float(s.max()), float(s.min())  # 두 폭풍 위치의 5 × 5 km 평균 UH
    # 직선 호도그래프: 반시계 방향 폭풍은 y < 0, 시계 방향 폭풍은 y > 0에서 찾는다 (명세 11 초안 6)
    south, north = y < 0, y > 0
    ss, sn = np.where(south[:, None], s, -np.inf), np.where(north[:, None], s, np.inf)
    r['cycH'], r['antiH'] = at(ss), at(-sn)
    r['scycH'], r['santiH'] = float(ss.max()), float(sn.min())
    r['cycs'], r['antis'], r['cycsH'], r['antisH'] = cells(s, 1), cells(s, -1), cells(s, 1, True), cells(s, -1, True)
    # 회전하는 상승류의 정도: 3~6 km의 w > 5 m/s에서 |w ζ| 가중 부호, 그리고 w와 |ζ| 중심의 겹침
    r['corr'] = float(np.corrcoef(a, b)[0, 1]) if m.sum() > 20 else None
    h = y[None, :, None] < 0
    k = m & np.broadcast_to(h, m.shape)
    r['corrS'] = float(np.corrcoef(w[mid][k], ze[mid][k])[0, 1]) if k.sum() > 20 else None
    rows.append(r)
print(json.dumps(rows))
