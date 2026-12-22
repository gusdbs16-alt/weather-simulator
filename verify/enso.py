"""엘니뇨·라니냐 결합 모델(명세 09, 2026-12-22 개정 초안 3)의 선형 성장률과 주기, Gill 대기의 정상해. 웹 솔버와 독립된 계산.

웹 솔버는 시간 적분으로 답을 얻는다. 여기서는 해가 exp(λt)에 비례한다고 두고, 장파 근사의 켈빈파·로스비파 식을
x에 대해 특성선 위에서 정확히 적분한다. 격자나 시간 간격이 만든 감쇠가 없다.
- 통계 대기: 바람이 T_E 하나에 비례하므로 특성방정식 1 = μ G(λ)를 복소 뉴턴법으로 푼다.
- Gill 대기: 바람이 T(x) 전체에 따라 달라지므로 T(x)를 미지수로 두고 M(λ)T = T (M은 해양 칸 수의 정방 행렬)가
  고윳값 1을 갖는 λ를 뉴턴법으로 찾는다. 대기의 응답은 주기 그린 함수를 칸마다 해석적으로 적분해 직접 더한다
  (웹 솔버는 지수 적분으로 한 바퀴 도는 방법을 쓴다). 가열은 칸 안에 일정한 T를 자르지 않은 연속 가우스 함수로 평활한 값을
  적도 한 바퀴 4,000칸의 중심에서 잰 것이다 (웹 솔버는 400칸의 이산 가중 평균).
사용: python verify/enso.py <명령> [인자 …]   → JSON 출력
  modes <stat|gill> <μ …>      성장률이 가장 큰 모드의 [성장률 1/년, 주기 년]
  calib <stat|gill>            성장률 +0.30/년이 되는 μ
  gill                         G1 시험 가열에 대한 화면 격자의 u′, v′, 수렴과 G2 사영 계수
  check                        E4, E4b, E2b의 기준값
"""
import sys, os, json
import multiprocessing as mp
from math import lgamma
import numpy as np

DAY, YR = 86400.0, 365 * 86400.0
A_E, OM = 6.371e6, 7.292e-5
BETA = 2 * OM / A_E
NA, I0, NX = 400, 137, 174                                   # 대기 칸 수, 대양 서쪽 칸, 대양 칸 수 (웹 격자)
DXA = 2 * np.pi * A_E / NA
P = dict(H=150.0, c=2.5, beta=BETA, rho=1025.0, r=1 / (2.5 * YR), L=NX * DXA, eps=1 / (60 * DAY), gE=0.15,
         x0=0.5, Lx=0.15, Ly=9e5, yav=2e5, N=30)
CA, ALPHA, = 30.0, 1 / (2 * DAY)                              # Gill 대기
LS = np.sqrt(CA / (2 * BETA)); TS = 1 / np.sqrt(2 * BETA * CA); EPSA = ALPHA * TS; LXA = 2 * np.pi * A_E / LS
LH, NR = 5e5, 4000                                            # 가열의 동서 평활 e-배 반폭 [m], 고유값 계산의 대기 칸 수


def smooth_cells(t, dx):
    """G1: 웹과 같은 이산 평활. 주기 격자 칸 값 t, 칸 너비 dx [m] → Σ w_m t_{i−m} / Σ w_m, w_m = exp(−(mΔx/L_h)²), |m| ≤ ⌈3L_h/Δx⌉"""
    M = int(np.ceil(3 * LH / dx)); m = np.arange(-M, M + 1); w = np.exp(-(m * dx / LH) ** 2); w /= w.sum()
    return sum(wk * np.roll(t, k) for k, wk in zip(m, w))


def smooth_erf(xc, xe, L):
    """고유값 계산: 칸 [xe_j, xe_j+1] [m]에서 1인 함수를 연속 가우스 함수 exp(−(x/L_h)²)/(√π L_h)로 평활해 점 xc에서 잰 값의 행렬
    (주기 L, 가장 가까운 상만 더함: 다른 상은 erfc(L/2L_h) 이하)"""
    from scipy.special import erf
    c, h = 0.5 * (xe[1:] + xe[:-1]), xe[1:] - xe[:-1]; d = (xc[:, None] - c[None] + L / 2) % L - L / 2
    return 0.5 * (erf((d + h / 2) / LH) - erf((d - h / 2) / LH))


def hermite(M, y):
    f = np.zeros((M, y.size)); f[0] = np.pi ** -0.25 * np.exp(-y * y / 2); f[1] = np.sqrt(2) * y * f[0]
    for n in range(1, M - 1): f[n + 1] = np.sqrt(2 / (n + 1)) * y * f[n] - np.sqrt(n / (n + 1)) * f[n - 1]
    return f


def green(xe, xo, w, kind):
    """주기 영역에서 칸 [w_j, w_j+1] (무차원, 길이 오름차순)의 단위 가열이 점 xo에 만드는 q₀ (kind 0) 또는 q₂ (kind 2).
    q₀(X) = −∫₀^L e^{−εξ}F(X−ξ)dξ/(1−e^{−εL}),  q₂(X) = −∫₀^L e^{−3εξ}F(X+ξ)dξ/(1−e^{−3εL})"""
    k = EPSA if kind == 0 else 3 * EPSA; den = -np.expm1(-k * LXA); G = np.zeros((xo.size, xe.size - 1))
    for j in range(xe.size - 1):
        a, b = xe[j], xe[j + 1]
        for i, X in enumerate(xo):
            # 거리 ξ의 구간: q₀는 X − ξ ∈ [a, b] (mod L), q₂는 X + ξ ∈ [a, b] (mod L)
            lo, hi = ((X - b) % LXA, (X - a) % LXA) if kind == 0 else ((a - X) % LXA, (b - X) % LXA)
            if hi < lo: s = (1 - np.exp(-k * hi)) / k + (np.exp(-k * lo) - np.exp(-k * LXA)) / k   # 점이 칸 안에 있음
            else: s = (np.exp(-k * lo) - np.exp(-k * hi)) / k
            G[i, j] = -s / den
    return G


def gill_test():
    """G1: 시험 가열 (cos², 1 K 일정)에 대한 화면 격자(400칸 × 179줄)의 u′, v′, ε_a p′ + F_aD₀. G2: 사영 계수의 닫힌 꼴"""
    L = P['L']; x = (np.arange(NX) + 0.5) * DXA; xe = np.arange(NA + 1) * DXA / LS; xo = (np.arange(NA) + 0.5) * DXA / LS
    G0, G2 = green(xe, xo, None, 0), green(xe, xo, None, 2); Y = (-4.45e6 + 5e4 * np.arange(179))[:, None] / LS; e = np.exp(-Y * Y / 4); out = []
    for T in (np.where(abs(x - 0.7 * L) < 0.3 * L, np.cos(np.pi * (x - 0.7 * L) / (0.6 * L)) ** 2, 0), np.ones(NX)):
        F = np.zeros(NA); F[I0:I0 + NX] = T; F = smooth_cells(F, DXA); q0, q2 = (G0 @ F)[None], (G2 @ F)[None]; F = F[None]
        u = 0.5 * q0 * e + 0.5 * q2 * (Y * Y - 3) * e; v = (F + 4 * EPSA * q2) * Y * e; p = 0.5 * q0 * e + 0.5 * q2 * (Y * Y + 1) * e
        out.append([a.ravel().tolist() for a in (u, v, EPSA * p + F * e)])
    lam = P['c'] / CA; rho = (1 - lam) / (1 + lam); ga, gb = np.zeros(61), np.zeros(61)
    for k in range(31):
        a = np.pi ** 0.25 * np.sqrt(2 / (1 + lam)) * np.exp(0.5 * lgamma(2 * k + 1) - k * np.log(2) - lgamma(k + 1)) * rho ** k
        ga[2 * k] = a; gb[2 * k] = a * (2 * lam / (1 + lam) + 8 * lam * k / (1 - lam ** 2) - 3)
    return dict(f=out, ga=ga.tolist(), gb=gb.tolist())


class Model:
    def __init__(s, nx=1500, atm='stat', **kw):
        p = s.p = {**P, **kw}; s.atm = atm; s.n = n = np.arange(1, 2 * p['N'], 2); Re = np.sqrt(p['c'] / p['beta']); M = 2 * p['N'] + 1
        y = np.linspace(-24, 24, 24001); w = y[1] - y[0]; psi = hermite(M, y)
        box = np.abs(y * Re) <= p['yav']; av = psi[:, box].mean(1); I = psi.sum(1) * w
        tau = psi @ np.exp(-(y * Re / p['Ly']) ** 2) * w                           # 통계 대기 바람의 ψ_m 성분
        Y = y * Re / LS; ga = psi @ np.exp(-Y * Y / 4) * w; gb = psi @ ((Y * Y - 3) * np.exp(-Y * Y / 4)) * w   # a_m, b_m
        s.k = k = 1 / (p['rho'] * p['H'] * p['c'])
        proj = lambda t: (k * t[0], k * (n * t[n + 1] - np.sqrt(n * (n + 1)) * t[n - 1]) / (2 * n + 1))   # τ_m → (F₀, F_n)
        s.F0, s.Fn = proj(tau); s.Ga0, s.Gan = proj(0.5 * ga); s.Gb0, s.Gbn = proj(0.5 * gb)
        s.h0 = 0.5 * av[0]; s.hn = 0.5 * (av[n + 1] + np.sqrt((n + 1) / n) * av[n - 1])
        s.e = np.ones(n.size); s.e[0] = np.sqrt(0.5)                                # 동쪽 벽: R_n = e_n q₀(L)
        for i in range(1, n.size): m = n[i - 1]; s.e[i] = s.e[i - 1] * np.sqrt((m + 2) / (m + 3))
        s.west = I[n - 1] / np.sqrt(n * (n + 1)) / I[0]                             # 서쪽 벽: q₀(0) = Σ west_n R_n(0)
        s.nx = nx; s.dx = p['L'] / nx; s.x = (np.arange(nx) + 0.5) * s.dx; X = s.x / p['L']
        s.A = np.exp(-((X - p['x0']) / p['Lx']) ** 2); s.gam = p['eps'] * p['gE'] * 0.5 * (1 + np.tanh((X - 0.5) / 0.1))
        s.box = (X > 0.6) & (X < 0.9)
        if atm == 'gill':                                                           # T(x)의 칸 → 평활한 가열 (대기 NR칸) → 대양 칸 중심의 q₀, q₂
            Lr = 2 * np.pi * A_E; re = np.arange(NR + 1) * Lr / NR; S = smooth_erf(0.5 * (re[1:] + re[:-1]), I0 * DXA + np.arange(nx + 1) * s.dx, Lr)
            xo = (I0 * DXA + s.x) / LS; s.G0 = s._green_fast(re / LS, xo, 0) @ S; s.G2 = s._green_fast(re / LS, xo, 2) @ S

    @staticmethod
    def _green_fast(xe, xo, kind):
        """green()과 같은 식을 벡터로 계산 (칸 수가 많을 때)"""
        k = EPSA if kind == 0 else 3 * EPSA; den = -np.expm1(-k * LXA); a, b = xe[None, :-1], xe[None, 1:]; X = xo[:, None]
        lo, hi = ((X - b) % LXA, (X - a) % LXA) if kind == 0 else ((a - X) % LXA, (b - X) % LXA)
        inside = hi < lo
        s = np.where(inside, (1 - np.exp(-k * hi)) / k + (np.exp(-k * lo) - np.exp(-k * LXA)) / k, (np.exp(-k * lo) - np.exp(-k * hi)) / k)
        return -s / den

    def respond(s, lam, F0, Fn):
        """모드별 강제 F0 (nx, m), Fn (N, nx, m)에 대한 적도 수온약층 편차 [m] (nx, m). exp(λt)에 비례하는 해"""
        p, x, dx, L = s.p, s.x, s.dx, s.p['L']; k = (lam + p['r']) / p['c']
        def march(f, k):                                                            # q' = −k q + f, q(0) = 0: 칸 중심 값과 끝 값
            e = np.exp(-k * dx); src = f * (-np.expm1(-k * dx) / k); hs = -np.expm1(-k * dx / 2) / k; hf = np.exp(-k * dx / 2)
            q = np.zeros(f.shape, complex); a = np.zeros(f.shape[1:], complex)
            for i in range(f.shape[0]): q[i] = a * hf + f[i] * hs; a = a * e + src[i]
            return q, a
        K, KL = march(F0 / p['c'], k); Kh, KhL = np.exp(-k * x)[:, None], np.exp(-k * L)
        num, den, parts = 0, 1, []
        for i, n in enumerate(s.n):
            m = 2 * n + 1; q, a = march(Fn[i][::-1] * m / p['c'], k * m); hom = np.exp(-k * m * (L - x))[:, None]; homL = np.exp(-k * m * L)
            num = num + s.west[i] * (a + s.e[i] * KL * homL); den -= s.west[i] * s.e[i] * KhL * homL; parts.append((q[::-1], hom))
        a0 = num / den; h = s.h0 * (K + a0 * Kh); qL = KL + a0 * KhL
        for i, (q, hom) in enumerate(parts): h = h + s.hn[i] * (q + s.e[i] * qL * hom)
        return p['H'] * h

    def heq(s, lam):
        """통계 대기: 단위 응력 A(x)·exp(λt)에 대한 적도 수온약층 편차 [m]"""
        F = s.A[:, None]; return s.respond(lam, s.F0 * F, s.Fn[:, None, None] * F[None])[:, 0]

    def hmat(s, lam):
        """Gill 대기 (μ = 1): T(x)의 칸 값 → 적도 수온약층 편차 [m]의 행렬"""
        F0 = s.Ga0 * s.G0 + s.Gb0 * s.G2; Fn = s.Gan[:, None, None] * s.G0[None] + s.Gbn[:, None, None] * s.G2[None]
        return s.respond(lam, F0, Fn)

    def sigma(s, lam, mu, near=1.0):
        """결합 행렬 M(λ) = μ diag(γ/(λ+ε)) H(λ)의 고윳값 가운데 near에 가장 가까운 것"""
        if s.atm == 'stat': return mu * (s.gam * s.heq(lam))[s.box].mean() / (lam + s.p['eps'])
        from scipy.sparse.linalg import eigs
        M = mu * (s.gam / (lam + s.p['eps']))[:, None] * s.hmat(lam); return eigs(M, k=1, sigma=near, return_eigenvectors=False)[0]

    def solve(s, mu, z):
        """z [1/s]에서 시작해 μσ(λ) = 1의 근 λ를 뉴턴법으로 찾는다. 수렴하지 않으면 None"""
        d = 1e-4 / YR
        for _ in range(60):
            f0 = s.sigma(z, mu); f = f0 - 1; df = (s.sigma(z + d, mu, f0) - s.sigma(z - d, mu, f0)) / (2 * d)
            st = f / df; m = abs(st) * YR; st *= min(1, 0.4 / max(m, 1e-9)); z -= st
            if m < 1e-8: return z
            if abs(z) * YR > 40: return None
        return None

    @staticmethod
    def rate(z):
        w = abs(z.imag) * YR; return (round(z.real * YR, 4), round(2 * np.pi / w, 3) if w > 0.05 else 0)

    def modes(s, mu, starts=None):
        """성장률이 큰 순서의 (성장률 1/년, 주기 년; 0은 진동 없음). 시작값은 실수축을 포함한 격자(DENSE)이며 여러 프로세스로 나눠 푼다"""
        global _M, _mu
        _M, _mu = s, mu; st = starts or DENSE; jobs = min(len(st), int(os.environ.get('VERIFY_JOBS', '8')))
        if jobs > 1:
            with mp.get_context('fork').Pool(jobs) as pool: zs = pool.map(_solve, st)
        else: zs = [_solve(g) for g in st]
        out = []
        for z in zs:
            if z is not None and z.real * YR > -0.8:
                r = s.rate(z)
                if not any(abs(r[0] - o[0]) < 2e-3 and abs(r[1] - o[1]) < 2e-2 for o in out): out.append(r)
        return sorted(out, reverse=True)

    def calib(s, target=0.30):
        """성장률이 가장 큰 모드(진동 모드여야 함)의 성장률이 target이 되는 μ (할선법, 매번 전체 시작값으로 탐색)"""
        def top(mu): o = s.modes(mu); return o[0][0] - target, o
        a, b = (0.015, 0.025) if s.atm == 'stat' else (0.005, 0.008); fa, _ = top(a); fb, o = top(b)
        for _ in range(30):
            if abs(fb) < 1e-4: break
            a, fa, b = b, fb, b - fb * (b - a) / (fb - fa); fb, o = top(b)
        return b, o


DENSE = [(a, w) for a in (-.4, .3, 1, 2, 4, 7) for w in (0, .6, 1.2, 1.8, 2.4, 3.2, 4.5)]   # 시작값 (성장률 1/년, 각진동수 1/년)
_M = _mu = None
def _solve(g): return _M.solve(_mu, (g[0] + 1j * g[1]) / YR)


def steady(nx=3480, n=174, tau=0.03, **kw):
    """일정한 바람에 대한 정상 상태의 적도 수온약층 [m], n칸 평균"""
    return (tau * Model(nx=nx, **kw).heq(0j).real).reshape(n, -1).mean(1)


def balance():
    """마찰이 거의 없고 바람이 남북으로 넓을 때 바람 중심의 g′∂h/∂x를 τ/(ρ₀H)로 나눈 값"""
    M = Model(nx=3000, N=40, Ly=3e6, r=1 / (1000 * YR)); h = M.heq(0j).real; p = M.p; i = np.argmax(M.A); j = slice(i - 50, i + 51)
    return np.polyfit(M.x[j], h[j], 1)[0] * p['c'] ** 2 / p['H'] * p['rho'] * p['H'] / M.A[j].mean()


def longwave(years=3.5, nmax=59):
    """장파 근사의 위상속도 c/(2n+1)을 근사하지 않은 분산관계의 장파 해와 비교한 상대 오차의 최댓값 (n = 1~nmax)"""
    c, b, w = P['c'], P['beta'], 2 * np.pi / (years * YR); e = []
    for n in range(1, nmax + 1):                               # k² + (β/ω)k + (2n+1)β/c − ω²/c² = 0, 서진하는 파는 k < 0
        B, C = b / w, (2 * n + 1) * b / c - (w / c) ** 2; k = -2 * C / (B + np.sqrt(B * B - 4 * C)); e.append(abs(w / k / (-c / (2 * n + 1)) - 1))
    return max(e)


if __name__ == '__main__':
    cmd, *arg = sys.argv[1:] or ['check']
    if cmd == 'modes':
        atm, *mus = arg; kw = {}
        if mus and mus[0].startswith('N='): kw['N'] = int(mus.pop(0)[2:])
        M = Model(atm=atm, **kw); print(json.dumps({m: M.modes(float(m))[0] for m in mus}))
    elif cmd == 'calib':
        mu, o = Model(atm=arg[0]).calib(); print(json.dumps(dict(mu=mu, modes=o)))
    elif cmd == 'gill': print(json.dumps(gill_test()))
    else: print(json.dumps(dict(steady=steady().tolist(), balance=balance(), longwave=longwave())))
