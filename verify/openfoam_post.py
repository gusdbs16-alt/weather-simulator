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
for _, t in times:
    f = os.path.join(root, t, 'p_U.xy')
    if not os.path.exists(f):
        continue
    a = np.loadtxt(f, comments='#', ndmin=2)  # x y z Ux Uy Uz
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
print(json.dumps({'x': keys[:, 0].tolist(), 'y': keys[:, 1].tolist(), 'spd': (S / n).round(5).tolist(), 'u': (U / n).round(5).tolist(), 'v': (V / n).round(5).tolist(), 'n': n, 'per': int(cnt[0])}))
