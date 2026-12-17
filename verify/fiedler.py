"""Fiedler (1994) 식 5~8을 원문과 같은 꼴(회전 좌표계, 비압축성, 이류형)로 푸는 독립 코드. 웹 솔버와 식의 꼴, 이산화, 기압 해법이 모두 다르다.
사용: python verify/fiedler.py <2Ω> <ν₀> <바닥 점착 1|0> <격자 N> <끝 시각> [바깥 벽 v: zero|free]   → 마지막 20 시간 단위 평균을 JSON으로 출력
격자는 원문 식 15, 16 (α=0.25, β=0.3). 이류는 5차 풍상(좌표 변환), 시간은 RK3, 단계마다 기압 투영. 모두 무차원."""
import sys, json, numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import splu
O2, nu0, ns, N, T = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), float(sys.argv[5])
wall = -1 if (sys.argv[6] if len(sys.argv) > 6 else 'zero') == 'zero' else 1
R0, G = 2.0, 3
m = lambda x, a: np.sign(x) * (a * abs(x) + (2 - a) * abs(x) ** 3) / (1 + x * x)
refl = lambda x: np.where(x > 1, 2 - x, x)
def coord(a, L):  # 면과 중심 좌표, 유령 셀까지 (벽 밖은 거울 대칭)
    e = np.arange(-G, N + G + 1) / N; c = (np.arange(-G, N + G) + 0.5) / N
    f = lambda x: L * np.where(x > 1, 2 - m(refl(x), a), m(x, a))
    return f(e), f(c)
rf, rc = coord(0.25, R0); zf, zc = coord(0.3, 1.0)
nu = lambda z: nu0 + (2e-3 - nu0) * 0.5 * (1 + np.tanh(4 * (np.clip(z, 0, 1) - 0.7)))
rF, rC, zF, zC = rf[G:-G], rc[G:-G], zf[G:-G], zc[G:-G]
drC, dzC = np.diff(rF), np.diff(zF)                      # 셀 폭
drF, dzF = np.diff(rc)[G-1:N+G], np.diff(zc)[G-1:N+G]    # 중심 사이 거리 (면마다)
B = 1.264 * np.exp(-10 * rC[None] ** 2 - 20 * (zF[:, None] - 0.5) ** 2)

def padc(q, lo, hi, ax):   # 중심 변수의 유령 셀: 부호 lo, hi로 반사
    q = np.moveaxis(q, ax, 0); return np.moveaxis(np.concatenate([lo * q[G-1::-1], q, hi * q[:-G-1:-1]]), 0, ax)
def padf(q, ax):           # 면에 있고 벽에서 0인 변수: 홀함수로 반사
    q = np.moveaxis(q, ax, 0); return np.moveaxis(np.concatenate([-q[G:0:-1], q, -q[-2:-G-2:-1]]), 0, ax)
def d5(q, c, ax):          # 5차 풍상 ∂q/∂(index), q는 유령 셀 포함
    q = np.moveaxis(q, ax, 0); n = q.shape[0]; s = lambda k: q[G+k:n-G+k]
    up = (-2*s(-3) + 15*s(-2) - 60*s(-1) + 20*s(0) + 30*s(1) - 3*s(2)) / 60
    dn = (2*s(3) - 15*s(2) + 60*s(1) - 20*s(0) - 30*s(-1) + 3*s(-2)) / 60
    return np.where(c >= 0, np.moveaxis(up, 0, ax), np.moveaxis(dn, 0, ax))
hc, hf = lambda x: 0.5 * (x[2:] - x[:-2]), None
Jrf, Jrc = hc(np.concatenate([[rf[0]], rf, [rf[-1]]]))[G:-G], hc(np.concatenate([[rc[0]], rc, [rc[-1]]]))[G:-G]
Jzf, Jzc = hc(np.concatenate([[zf[0]], zf, [zf[-1]]]))[G:-G], hc(np.concatenate([[zc[0]], zc, [zc[-1]]]))[G:-G]

sb = -1 if ns else 1
nuC, nuF = nu(zC)[:, None], nu(zF)[:, None]
def rhs(u, v, w):
    # u (N, N+1), v (N, N), w (N+1, N); 축 0은 z
    ur, uz = padf(u, 1), padc(u, sb, 1, 0); vr, vz = padc(v, -1, wall, 1), padc(v, sb, 1, 0); wr, wz = padc(w, 1, 1, 1), padf(w, 0)
    # u
    wu = np.zeros_like(u); wu[:, 1:-1] = 0.25 * (w[:-1, :-1] + w[:-1, 1:] + w[1:, :-1] + w[1:, 1:])
    vu = np.zeros_like(u); vu[:, 1:-1] = 0.5 * (v[:, :-1] + v[:, 1:])
    fu = -u * d5(ur, u, 1) / Jrf - wu * d5(uz, wu, 0) / Jzc[:, None]
    i = slice(1, -1)
    fu[:, i] += vu[:, i] ** 2 / rF[i] + O2 * vu[:, i]
    g = rC * np.diff(u, axis=1) / drC; fu[:, i] += nuC * (np.diff(g, axis=1) / drF[i] / rF[i] - u[:, i] / rF[i] ** 2)
    g = nuF * np.diff(uz[G-1:-(G-1)], axis=0) / dzF[:, None]; fu += np.diff(g, axis=0) / dzC[:, None]
    # v
    uc, wc = 0.5 * (u[:, 1:] + u[:, :-1]), 0.5 * (w[1:] + w[:-1])
    fv = -uc * d5(vr, uc, 1) / Jrc - wc * d5(vz, wc, 0) / Jzc[:, None] - uc * v / rC - O2 * uc
    g = rF * np.diff(vr[:, G-1:-(G-1)], axis=1) / drF; fv += nuC * (np.diff(g, axis=1) / drC / rC - v / rC ** 2)
    g = nuF * np.diff(vz[G-1:-(G-1)], axis=0) / dzF[:, None]; fv += np.diff(g, axis=0) / dzC[:, None]
    # w
    uw = np.zeros_like(w); uw[1:-1] = 0.5 * (uc[:-1] + uc[1:])
    fw = -uw * d5(wr, uw, 1) / Jrc - w * d5(wz, w, 0) / Jzf[:, None] + B
    g = rF * np.diff(wr[:, G-1:-(G-1)], axis=1) / drF; fw += nuF * np.diff(g, axis=1) / drC / rC
    g = nuC * np.diff(w, axis=0) / dzC[:, None]; fw[1:-1] += np.diff(g, axis=0) / dzF[1:-1, None]
    fu[:, 0] = fu[:, -1] = 0; fw[0] = fw[-1] = 0
    return fu, fv, fw

def lap1(area, dist, vol):
    a = np.concatenate([[0], area[1:-1] / dist[1:-1], [0]]); return sp.diags([a[1:-1] / vol[1:], -(a[:-1] + a[1:]) / vol, a[1:-1] / vol[:-1]], [-1, 0, 1])
A = (sp.kron(sp.eye(N), lap1(rF, drF, rC * drC)) + sp.kron(lap1(np.ones(N + 1), dzF, dzC), sp.eye(N))).tolil(); A[0, :] = 0; A[0, 0] = 1
LU = splu(A.tocsc())
def project(u, w):
    d = np.diff(rF * u, axis=1) / drC / rC + np.diff(w, axis=0) / dzC[:, None]; b = d.ravel(); b[0] = 0
    p = LU.solve(b).reshape(N, N); u[:, 1:-1] -= np.diff(p, axis=1) / drF[1:-1]; w[1:-1] -= np.diff(p, axis=0) / dzF[1:-1, None]; return p

u, v, w = np.zeros((N, N + 1)), np.zeros((N, N)), np.zeros((N + 1, N)); t, nxt, acc, na = 0.0, 0.0, 0, 0
win = rC <= 0.5; kw = N // 2; jm = np.argmin(abs(zC - 0.5))
while t < T - 1e-9:
    c = (np.max(abs(u)[:, 1:] / drC) + 0) ; cfl = max(np.max(np.maximum(abs(u[:, 1:]), abs(u[:, :-1])) / drC + np.maximum(abs(w[1:]), abs(w[:-1])) / dzC[:, None]), 1e-9)
    dt = min(0.01, 0.9 / cfl, 0.2 * min(drC.min(), dzC.min()) ** 2 / nu0, 0.15 * np.min(dzC ** 2 / nu(zC)), T - t)
    a = (u, v, w)
    for s in (1/3, 1/2, 1):
        f = rhs(*a); a = tuple(q + s * dt * g for q, g in zip((u, v, w), f)); p = project(a[0], a[2]) / (s * dt)
    u, v, w = a; t += dt
    if t >= nxt:
        nxt += 1; phi = p - p[jm, -1]; uc, wc = 0.5 * (u[:, 1:] + u[:, :-1]), 0.5 * (w[1:] + w[:-1]); V = v[:, win]; k, j = np.unravel_index(V.argmax(), V.shape)
        M = lambda r: np.interp(r, rC, rC * (v[jm] / (O2 / 2) + rC)) if O2 else 0.0
        d = np.array([V.max(), wc[:, win].max(), phi[:, win].min(), uc[:, win].min(), zC[k], rC[j], M(0.5), M(1.0), wc.min()])
        if not np.isfinite(d).all(): print('발산', t); sys.exit(1)
        if t > T - 20: acc, na = acc + d, na + 1
        if round(nxt) % 10 == 1: print(f'{t:.0f}', *np.round(d, 3), f'dt={dt:.4f}', file=sys.stderr, flush=True)
print(json.dumps(dict(zip(['vmax', 'wmax', 'pmin', 'umin', 'zv', 'rv', 'M05', 'M10', 'wwall'], (acc / na).round(4).tolist()))))
