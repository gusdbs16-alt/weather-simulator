"""해륙풍 참조 해 (명세 20 R1~R3). 이 모델의 유한체적·RK3와 달리 x는 cos/sin 급수, z는 Chebyshev 점으로 푼다.

사용법: sea_breeze.py <linear|nonlinear|column> <입력.json> > 출력.json
입력: {dT, lat, N, K0, A, xw, L(옆 벽까지의 거리), t: [s], x: [...], z: [...], linf?}
"""
import sys, json
import numpy as np
from scipy.linalg import expm
from scipy.fft import dct, dst, idct, idst

G, TH0, OM, L, H = 9.81, 290.0, 2 * np.pi / 86400, 3000e3, 10e3


def cheb(n):
    """[0, H]의 Chebyshev 점(오름차순), 미분 행렬, 0부터 z까지의 적분 행렬"""
    t = np.cos(np.pi * np.arange(n + 1) / n); c = np.r_[2, np.ones(n - 1), 2] * (-1.0) ** np.arange(n + 1)
    X = np.tile(t, (n + 1, 1)).T; dX = X - X.T; D = np.outer(c, 1 / c) / (dX + np.eye(n + 1)); D -= np.diag(D.sum(1))
    z = H * (1 + t[::-1]) / 2; D = D[::-1, ::-1] * 2 / H
    S = np.zeros((n + 1, n + 1)); S[1:, 1:] = np.linalg.inv(D[1:, 1:])
    # D[1:, 1:] F = f[1:] (F(0) = 0). f(0)은 쓰이지 않지만, f가 n − 1차 이하 다항식이면 정확하다
    return z, D, S


def interp(zc, z):
    """Chebyshev 점 → 임의 z의 무게중심 보간 행렬"""
    n = len(zc) - 1; w = (-1.0) ** np.arange(n + 1); w[0] *= 0.5; w[-1] *= 0.5
    d = z[:, None] - zc[None, :]; hit = np.abs(d) < 1e-9; d[hit] = 1
    M = w / d; M /= M.sum(1)[:, None]
    for r in np.where(hit.any(1))[0]: M[r] = hit[r]
    return M


class Modes:
    """모드마다의 선형 연산자. 미지수는 안쪽 점(1..n-1)의 u, v, b. 바닥 값은 정해 주고 꼭대기는 ∂/∂z = 0"""
    def __init__(s, c, nz):
        s.c = c; s.z, s.D, s.S = cheb(nz); n = s.n = nz - 1; D = s.D
        s.f = 2 * 7.292e-5 * np.sin(np.radians(c['lat'])); s.N2 = c['N'] ** 2
        s.E = np.zeros((nz + 1, n)); s.E[1:nz] = np.eye(n); s.E[nz] = -D[nz, 1:nz] / D[nz, nz]         # 안쪽 → 전체
        s.e0 = np.zeros(nz + 1); s.e0[0] = 1; s.e0[nz] = -D[nz, 0] / D[nz, nz]                            # 바닥 값 → 전체
        al = np.where(s.z > 6e3, 0.5 * (1 - np.cos(np.pi * (s.z - 6e3) / (H - 6e3))), 0) / 3000
        s.al = al[1:nz]; s.D2 = (D @ D)[1:nz]; s.q = s.S[nz]                                             # q f = ∫₀ᴴ f dz
        qi = s.q @ s.E; s.P = np.eye(n) - np.outer(np.ones(n), qi) / qi.sum()                             # ∫u dz = 0이 되는 투영

    def op(s, k):
        n, c, E = s.n, s.c, s.E; nz = n + 1; I = np.eye(n); Z = np.zeros((n, n))
        V = c['K0'] * s.D2 @ E - np.diag(c['A'] * k * k + s.al)
        phi = (s.S - np.ones((nz + 1, 1)) * s.q)[1:nz]                                                    # φ = −∫_z^H b
        Wz = -k * s.S[1:nz] @ E                                                                          # ŵ = −k∫₀ᶻ û
        M = np.block([[s.P @ V, s.P * s.f, s.P @ (k * phi @ E)], [-s.f * I, V, Z], [-s.N2 * Wz, Z, V]])
        g = np.r_[s.P @ (k * phi @ s.e0), np.zeros(n), c['K0'] * s.D2 @ s.e0]
        return M, g


def forcing(c, m):
    x = (np.arange(m) + 0.5) / m * 2 * L - L
    a = dct(0.5 * (1 + np.tanh(x / c['xw'])), type=2) / m; a[0] /= 2
    return a * G / TH0 * c['dT']


def synth(md, c, Y, B, x, z):
    """모드 계수 (안쪽 u, v, b)[k, 3n]와 바닥 b 계수 → 물리 공간"""
    n = md.n; kk = np.arange(len(Y)) * np.pi / (2 * L); I = interp(md.z, z); Sn, Cs = np.sin(np.outer(kk, x + L)), np.cos(np.outer(kk, x + L))
    U, V, Bq = (Y[:, j * n:(j + 1) * n] @ md.E.T for j in range(3)); Bq = Bq + B[:, None] * md.e0
    Wq = -(kk[:, None] * U) @ md.S.T
    return {'u': (I @ U.T @ Sn).tolist(), 'v': (I @ V.T @ Sn).tolist(), 'w': (I @ Wq.T @ Cs).tolist(), 'b': (I @ Bq.T @ Cs).tolist()}


def linear(c, nz=72, nk=900):
    md = Modes(c, nz); F = forcing(c, 8192)[:nk]; n3 = 3 * md.n; t0 = min(c['t']); out = {t: np.zeros((nk, n3)) for t in c['t']}
    for j in range(nk):
        M, g = md.op(j * np.pi / (2 * L)); Y = np.linalg.solve(1j * OM * np.eye(n3) - M, g.astype(complex)); E = expm(M * t0)
        for t in c['t']:
            e, r = Y, int(round(t / t0))
            for _ in range(r): e = E @ e
            out[t][j] = F[j] * (np.exp(1j * OM * t) * Y - e).imag
    return md, {t: (out[t], F * np.sin(OM * t)) for t in c['t']}


def nonlinear(c, nz=64, nx=2048, dt=15.0):
    md = Modes(c, nz); n, E = md.n, md.E; nk = 2 * nx // 3; F = forcing(c, nx)[:nk]; kk = np.arange(nk) * np.pi / (2 * L); t1 = max(c['t']); steps = int(round(t1 / dt))
    ops = [md.op(k) for k in kk]; Ms = np.stack([o[0] for o in ops]); gs = np.stack([o[1] for o in ops]) * F[:, None]; I3 = np.eye(3 * n)
    inv1, inv2 = np.linalg.inv(I3 - dt * Ms), np.linalg.inv(1.5 * I3 - dt * Ms); del Ms
    pad = lambda a: np.pad(a, ((0, nx - nk), (0, 0)))
    cosx = lambda a: idct(pad(np.concatenate([2 * a[:1], a[1:]])), type=2, axis=0) * nx                                                        # Σ a_k cos
    def sinx(a): q = pad(a); return idst(np.roll(q, -1, axis=0), type=2, axis=0) * nx                                                            # Σ a_k sin (k=0 항 없음)
    def tocos(f): a = dct(f, type=2, axis=0)[:nk] / nx; a[0] /= 2; return a
    def tosin(f): a = dst(f, type=2, axis=0) / nx; return np.roll(a, 1, axis=0)[:nk] * (np.arange(nk) > 0)[:, None]
    def N(Y, t):
        B = F * np.sin(OM * t); U, V, Bq = (Y[:, j * n:(j + 1) * n] @ E.T for j in range(3)); Bq = Bq + B[:, None] * md.e0; W = -(kk[:, None] * U) @ md.S.T; K = kk[:, None]
        u, w = sinx(U), cosx(W); o = []
        for Q, odd in ((U, 1), (V, 1), (Bq, 0)):
            qx = cosx(K * Q) if odd else sinx(-K * Q); qz = (sinx if odd else cosx)(Q @ md.D.T); o.append((tosin if odd else tocos)(-(u * qx + w * qz))[:, 1:nz])
        o[0] = o[0] @ md.P.T; return np.concatenate(o, axis=1)
    mv = lambda M, r: np.einsum('kij,kj->ki', M, r); Y0 = np.zeros((nk, 3 * n)); N0 = N(Y0, 0.0); Y1 = mv(inv1, Y0 + dt * (N0 + gs * np.sin(OM * dt)))
    for s in range(2, steps + 1):
        t = s * dt; N1 = N(Y1, t - dt); Y0, Y1 = Y1, mv(inv2, 2 * Y1 - 0.5 * Y0 + dt * (2 * N1 - N0 + gs * np.sin(OM * t))); N0 = N1
    return md, {t1: (Y1, F * np.sin(OM * t1))}


def column(c, f=4):
    """1차원 열·운동량 확산 (전향력 없음). 대류 혼합은 전체 경도 N² + ∂b/∂z에 비례한다. 미지수 b, u, v, ∫u dz = 0"""
    from scipy.integrate import solve_ivp
    zc = np.asarray(c['zf']); zf = np.unique(np.concatenate([zc[:-1] + (zc[1:] - zc[:-1]) * j / f for j in range(f)] + [zc[-1:]])); z = 0.5 * (zf[1:] + zf[:-1]); dz = np.diff(zf); Z = np.diff(z); n = len(z)
    l = zf[1:-1] / (1 + zf[1:-1] / c['linf']); al = np.where(z > 6e3, 0.5 * (1 - np.cos(np.pi * (z - 6e3) / (H - 6e3))), 0) / 3000; bs = G / TH0 * c['dT']; N2 = c['N'] ** 2

    def rhs(t, y):
        b, u, v = y.reshape(3, n); g = np.diff(b) / Z; Kt = l * l * np.sqrt(np.maximum(-(N2 + g), 0)); K = c['K0'] + Kt
        fl = lambda q, qs: np.r_[c['K0'] * (q[0] - qs) / (dz[0] / 2), K * np.diff(q) / Z, 0]
        db = np.diff(fl(b, bs * np.sin(OM * t)) + np.r_[0, Kt * N2, 0]) / dz - al * b
        du = np.diff(fl(u, 0)) / dz - al * u; du -= (du * dz).sum() / H
        return np.r_[db, du, np.diff(fl(v, 0)) / dz - al * v]
    u0 = 5 * np.cos(np.pi * z / H); u0 -= (u0 * dz).sum() / H
    r = solve_ivp(rhs, (0, max(c['t'])), np.r_[0 * z, u0, 0 * z + 5], method='BDF', rtol=1e-6, atol=1e-8, max_step=300, t_eval=c['t'])
    return {str(int(t)): {q: np.interp(c['z'], z, r.y[k * n:(k + 1) * n, j]).tolist() for k, q in enumerate('buv')} for j, t in enumerate(r.t)}


if __name__ == '__main__':
    kind = sys.argv[1]; c = json.load(open(sys.argv[2])); L = c.get('L', L)
    if kind == 'column': print(json.dumps(column(c))); sys.exit()
    x, z = np.asarray(c['x'], float), np.asarray(c['z'], float); kw = c.get('res', {})
    md, r = (linear if kind == 'linear' else nonlinear)(c, **kw)
    print(json.dumps({str(int(t)): synth(md, c, Y, B, x, z) for t, (Y, B) in r.items()}))
