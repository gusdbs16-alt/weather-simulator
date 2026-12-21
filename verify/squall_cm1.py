"""CM1 출력에서 명세 21의 진단량을 5분마다 뽑는다. 사용: python verify/squall_cm1.py <cm1out.nc> → 표준 출력에 JSON (행 목록)

정의는 web/sims/squall-line/physics.js의 diagnose와 같다. 누적 강수는 rain [cm] × 10 × Δx [kg/m].
"""
import json, sys
import numpy as np
import netCDF4 as nc

G, EPS = 9.81, 287.0 / 461.5  # 상수를 맞춰 빌드한 CM1 (verify/cm1_constfix.py)
d = nc.Dataset(sys.argv[1])
km = lambda v: np.asarray(d[v][:], float).ravel() * (1000.0 if getattr(d[v], 'units', '') == 'km' else 1.0)
t, x, z = np.asarray(d['time'][:], float), km('xh'), km('zh')
nx, dx, dz = len(x), x[1] - x[0], z[1] - z[0]
f = lambda v, n: np.asarray(d[v][n, :, 0, :], float)
q0 = f('qv', 0)
base = (f('th', 0) * (1 + q0 / EPS) / (1 + q0))[:, -1][:, None]  # 기포 밖의 기둥 = 기본장
n12, off = int(round(12e3 / dx)), np.arange(-int(round(40e3 / dx)), int(round(10e3 / dx)) + 1)
back = np.arange(-int(round(15e3 / dx)), -int(round(5e3 / dx)) + 1)
lo, hi = (z > 1e3) & (z < 3e3), (z > 6e3) & (z < 9e3)
rows, j = [], None
for n in range(len(t)):
    qv = f('qv', n)
    p = f('th', n) * (1 + qv / EPS) / (1 + qv + f('qc', n) + f('qr', n)) - base
    w, cold = f('winterp', n), p[0] < -1
    if j is None:
        j = int(np.where(cold)[0].max()) if cold.any() else None
    else:
        j += next((s for s in range(n12, -n12 - 1, -1) if cold[(j + s) % nx]), 0)
    r = dict(t=round(float(t[n])), wmax=max(float(w.max()), 0.0), rain=float(np.asarray(d['rain'][n, 0, :], float).sum() * 10 * dx), front=None, wl=None, C=None, tilt=None)
    if j is not None:
        sub = w[:, (j + off) % nx]
        a, b = np.clip(sub[lo], 0, None).sum(0), np.clip(sub[hi], 0, None).sum(0)
        B = (G * p / base)[:, (j + back) % nx]
        r.update(front=float(x[0] + j * dx), wl=max(float(sub.max()), 0.0), C=float(np.sqrt(2 * (-B * np.cumprod(B < 0, axis=0)).sum(0) * dz).mean()),
                 tilt=float(((b * off).sum() / b.sum() - (a * off).sum() / a.sum()) * dx) if a.sum() > 0 and b.sum() > 0 else None)
    rows.append(r)
print(json.dumps(rows))
