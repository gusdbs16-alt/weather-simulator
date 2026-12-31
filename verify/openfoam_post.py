"""OpenFOAM 표본점 시간열(postProcessing/pts/<시각>/p_U.xy)을 이 모델의 셀마다 평균한다 (명세 22의 B6).
사용: python verify/openfoam_post.py <사례 폴더> <t0> <셀 간격 m>
표본점은 이 모델 셀 중심에서 x, y로 ±(간격/4) 떨어진 네 점이다. 네 점의 속도를 먼저 평균해 셀의 속도로 삼고(이 모델의 4 m 셀 값에 대응),
그 수평 풍속을 시간 평균한다. 출력(JSON): x, y (셀 중심), spd (평균 수평 풍속), u, v (평균 바람), n (표본 수)"""
import sys, os, json
import numpy as np

case, t0, h = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
root = os.path.join(case, 'postProcessing', 'pts')
times = sorted((float(t), t) for t in os.listdir(root) if float(t) >= t0 - 1e-9)
acc = {}
keys = None
n = 0
prof = None  # 평가 고도(2.5 m) 말고 다른 고도의 점 (건물 없는 계산): 점마다 속도의 합과 제곱합
for _, t in times:
    f = os.path.join(root, t, 'p_U.xy')
    if not os.path.exists(f):
        continue
    a = np.loadtxt(f, comments='#', ndmin=2)  # x y z Ux Uy Uz
    hi = np.abs(a[:, 2] - 2.5) > 0.01
    if hi.any():
        q = a[hi]; prof = prof or [q[:, 2].round(4), 0., 0.]; prof[1] = prof[1] + q[:, 3:6]; prof[2] = prof[2] + q[:, 3:6]**2; a = a[~hi]
    cx = np.round((np.floor(a[:, 0] / h) + 0.5) * h, 6)  # 점이 속한 이 모델 셀의 중심 (셀 면은 간격의 배수)
    cy = np.round((np.floor(a[:, 1] / h) + 0.5) * h, 6)
    k = np.stack([cx, cy], axis=1)
    if keys is None:
        keys, inv = np.unique(k, axis=0, return_inverse=True)
        cnt = np.bincount(inv, minlength=len(keys))
        if not np.all(cnt == cnt[0]):
            raise SystemExit(f'셀마다 표본점 수가 다르다: {np.unique(cnt)}')
        S = np.zeros(len(keys)); U = np.zeros(len(keys)); V = np.zeros(len(keys))
    else:
        k2, inv = np.unique(k, axis=0, return_inverse=True)
        if k2.shape != keys.shape or not np.allclose(k2, keys):
            raise SystemExit(f'{t}: 표본점이 달라졌다')
    inv = inv.ravel()
    u = np.bincount(inv, weights=a[:, 3], minlength=len(keys)) / cnt
    v = np.bincount(inv, weights=a[:, 4], minlength=len(keys)) / cnt
    S += np.hypot(u, v); U += u; V += v; n += 1
if n == 0:
    raise SystemExit('표본이 없다')
out = {}
if prof:
    zq = np.unique(prof[0]); m = prof[1] / n; var = np.maximum(prof[2] / n - m**2, 0); av = lambda v: [[float(v[prof[0] == z, i].mean()) for z in zq] for i in range(3)]
    M, V2 = av(m), av(var); out['prof'] = {'z': zq.tolist(), 'U': M[0], 'V': M[1], 'su': np.sqrt(V2[0]).tolist(), 'sv': np.sqrt(V2[1]).tolist(), 'sw': np.sqrt(V2[2]).tolist()}
vol = os.path.join(case, 'postProcessing', 'vol')
if os.path.isdir(vol):  # 시간 평균 바람 (명세 22d): 끝에 한 번 뽑은 점을 셀마다 네 점으로 평균한다
    a = np.loadtxt(os.path.join(vol, max(os.listdir(vol), key=float), 'q_UMean.xy'), comments='#', ndmin=2)
    k3 = np.stack([np.round((np.floor(a[:, 0] / h) + 0.5) * h, 6), np.round((np.floor(a[:, 1] / h) + 0.5) * h, 6), a[:, 2].round(3)], axis=1)
    c3, inv = np.unique(k3, axis=0, return_inverse=True); inv = inv.ravel(); m = np.bincount(inv, minlength=len(c3))
    if not np.all(m == 4):
        raise SystemExit(f'평균 바람의 셀마다 표본점 수가 다르다: {np.unique(m)}')
    mean3 = [np.bincount(inv, weights=a[:, 3 + i], minlength=len(c3)) / m for i in range(3)]
    out['vol'] = {**{n_: c3[:, i].tolist() for i, n_ in enumerate('xyz')}, **{n_: mean3[i].round(4).tolist() for i, n_ in enumerate('uvw')}}
print(json.dumps({**out, 'x': keys[:, 0].tolist(), 'y': keys[:, 1].tolist(), 'spd': (S / n).round(5).tolist(), 'u': (U / n).round(5).tolist(), 'v': (V / n).round(5).tolist(), 'n': n, 'per': int(cnt[0])}))
