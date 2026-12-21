"""CM1 출력(cm1out.nc)에서 이 모델과 같은 정의의 진단량을 뽑는다 (명세 12 M7, 13 C4, 10 P5).

사용: python verify/cm1_read.py <종류> <cm1out.nc>  → 표준 출력에 JSON
  bf02     시각마다 최대 w, θ_ρ′ = 0.5 K 등치선의 최고 고도(셀 중심), θ_ρ′ > 0인 공기의 질량 가중 평균 고도
  cell     1분마다 최대·최소 w, 누적 강수 [kg m⁻¹] (rain [cm] × 10 × Δx, 전체 폭), 구름 꼭대기 (q_c ≥ 0.1 g/kg인 셀 중심의 최고 고도)
  typhoon  1시간마다 V_max, 최하층 대칭축과 같은 시각 바깥 경계의 기압 차, 최하층 RMW
θ_ρ = θ (1 + q_v/ε)/(1 + q_v + q_l), 건조 공기 밀도 ρ_d = p/(R_d T (1 + q_v/ε)). 상수는 이 모델과 맞춰 빌드한 CM1의 값 (R_d = 287, c_p = 1004, R_v = 461.5; verify/cm1_constfix.py).
"""
import json, sys
import numpy as np
import netCDF4 as nc

RD, RV, P00, CP = 287.0, 461.5, 1.0e5, 1004.0
EPS = RD / RV
kind, path = sys.argv[1], sys.argv[2]
d = nc.Dataset(path)
t = np.asarray(d['time'][:], float)
km = lambda v: np.asarray(d[v][:], float) * (1000.0 if getattr(d[v], 'units', '') == 'km' else 1.0)  # 좌표를 m로 (CM1은 km로 쓴다)
z, x = km('zh'), km('xh')
if z.ndim > 1:
    z = z.reshape(-1)[: len(d.dimensions['zh'])]


def f3(name, n):
    return np.asarray(d[name][n, :, 0, :], float)


def thr(n):
    th, qv = f3('th', n), f3('qv', n)
    ql = sum(f3(q, n) for q in ('qc', 'qr', 'ql') if q in d.variables)
    return th * (1 + qv / EPS) / (1 + qv + ql), th, qv


out = {'t': t.tolist()}
if kind == 'bf02':
    base = thr(0)[0][:, -1][:, None]  # 오른쪽 끝 기둥(기포 밖) = 기본장
    rows = []
    for n in range(len(t)):
        tr, th, qv = thr(n)
        p = tr - base
        w = f3('winterp' if 'winterp' in d.variables else 'w', n)
        hit = (p >= 0.5).any(axis=1)
        top = float(z[hit].max()) if hit.any() else 0.0
        prs = f3('prs', n)
        rho = prs / (RD * th * (prs / P00) ** (RD / CP) * (1 + qv / EPS))
        m = np.where(p > 0, p, 0.0) * rho
        rows.append({'t': float(t[n]), 'wmax': float(w.max()), 'top': top, 'zm': float((m.sum(axis=1) * z).sum() / m.sum())})
    out['rows'] = rows
elif kind == 'cell':
    rain = np.asarray(d['rain'][:, 0, :], float) * 10.0  # cm → kg m⁻² (mm)
    dx = np.diff(km('xf'))
    rows = []
    for n in range(len(t)):
        w = f3('winterp' if 'winterp' in d.variables else 'w', n)
        q = sum(f3(v, n) for v in ('qc', 'qr') if v in d.variables)
        cl = (f3('qc', n) >= 1e-4).any(axis=1) if 'qc' in d.variables else np.zeros_like(z, bool)
        rows.append({'t': float(t[n]), 'wmax': float(w.max()), 'wmin': float(w.min()), 'rain': float((rain[n] * dx).sum()),
                     'top': float(z[cl].max()) if cl.any() else 0.0, 'qmax': float(q.max())})
    out['rows'] = rows
elif kind == 'typhoon':
    rows = []
    for n in range(len(t)):
        v = np.asarray(d['vinterp'][n, :, 0, :], float)
        v1 = v[0]
        i = int(np.argmax(v1))
        if 0 < i < len(v1) - 1:  # 이웃 세 점 포물선
            a, b, c = v1[i - 1], v1[i], v1[i + 1]
            den = a - 2 * b + c
            s = 0.5 * (a - c) / den if den != 0 else 0.0
            rmw = float(x[i] + s * (x[i + 1] - x[i - 1]) / 2)
        else:
            rmw = float(x[i])
        p1 = np.asarray(d['prs'][n, 0, 0, :], float)
        rows.append({'t': float(t[n]), 'vmax': float(v.max()), 'v1': float(v1.max()), 'rmw': rmw, 'dp': float((p1[0] - p1[-1]) / 100.0)})
    out['rows'] = rows
print(json.dumps(out))
