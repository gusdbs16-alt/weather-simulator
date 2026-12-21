"""CM1 산악파 출력에서 이 모델과 같은 정의의 값을 뽑는다 (명세 19 W6~W8).

사용: mountain_cm1.py <cm1out.nc> <평균 시작 h> <평균 끝 h> <U0> <S> [jump]  → JSON
jump를 주면 물뜀 진단 격자(x = 0~70 km 500 m 간격, 높이 0~6 km 125 m 간격)의 평균 온위 thj를 함께 낸다 (명세 19 W12~W14).
수평 좌표는 격자 번호로 정한다 (x = −150 km + (i + ½)·500 m). 각 기둥에서 높이로 선형 보간하고, 최하층 아래는 최하층 값을 쓴다.
"""
import json, sys
import numpy as np
import netCDF4 as nc

d = nc.Dataset(sys.argv[1]); a, b, U0, S = (float(v) for v in sys.argv[2:6])
t = np.asarray(d['time'][:], float) / 3600
nx = len(d.dimensions['xh']); x = -150e3 + (np.arange(nx) + 0.5) * 500.0
zs = np.asarray(d['zs'][0, 0, :] if d['zs'].ndim == 3 else d['zs'][0, :], float)
zh = np.asarray(d['zh'][:], float); zh = zh * (1000 if zh.max() < 1000 else 1); H = 24e3
z = zh[:, None] + zs[None, :] * (1 - zh[:, None] / H)                       # 지형 좌표 (두 모델 같음)
X, Z = -30e3 + 500 * np.arange(181), 250.0 * np.arange(1, 41)
JX, JZ = 500.0 * np.arange(141), 125.0 * np.arange(49); JUMP = len(sys.argv) > 6 and sys.argv[6] == 'jump'


def sample(f, X=X, Z=Z):
    g = np.array([np.interp(Z, z[:, i], f[:, i]) for i in range(nx)])       # [x, z]
    return np.array([np.interp(X, x, g[:, k]) for k in range(len(Z))])


def fields(n):
    u = np.asarray(d['uinterp'][n, :, 0, :], float); w = np.asarray(d['winterp'][n, :, 0, :], float); th = np.asarray(d['th'][n, :, 0, :], float)
    return u, w, th


lee = (x >= 0) & (x <= 40e3); win = (x >= -30e3) & (x <= 60e3); zm = 0.5 * (z[1:] + z[:-1]); rows, acc, um, over, tj = [], [], [], None, []
for n, tt in enumerate(t):
    u, w, th = fields(n); us = np.array([np.interp(zs[i] + 125.0, z[:, i], u[:, i]) for i in range(nx)]); sfc = float(us[lee].max()); g = np.diff(th, axis=0) / np.diff(z, axis=0)
    ov = float(g[:, win][(zm[:, win] >= 1e3) & (zm[:, win] <= 6e3)].min()); rows.append([float(tt), sfc, float(x[lee][us[lee].argmax()]), ov])
    if ov < -1e-3 and over is None: over = float(tt)
    if a - 1e-6 <= tt <= b + 1e-6:
        up = u - (U0 + S * np.minimum(z, 1e4)); acc.append((sample(w), sample(up))); um.append(sfc)
        if JUMP: tj.append(sample(th, JX, JZ))
w, u = (np.mean([q[j] for q in acc], axis=0) for j in (0, 1))
print(json.dumps({'series': rows, 'over': over, 'umax': float(np.mean(um)), 'mean': {'w': w.ravel().tolist(), 'u': u.ravel().tolist()},
                  'end': {'w': acc[-1][0].ravel().tolist(), 'u': acc[-1][1].ravel().tolist()}, 'n': len(acc), 'hmax': float(zs.max()), 'thj': np.mean(tj, axis=0).ravel().tolist() if JUMP else None}))
