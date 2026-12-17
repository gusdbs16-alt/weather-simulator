"""엘니뇨·라니냐 결합 모델(명세 09)의 선형 성장률과 주기. 웹 솔버와 독립된 계산.

웹 솔버는 시간 적분으로 답을 얻는다. 여기서는 해가 exp(λt)에 비례한다고 두고, 장파 근사의 켈빈파·로스비파
식을 x에 대해 적분(특성선 위의 구적)해 λ의 특성방정식 1 = μ G(λ)를 복소 뉴턴법으로 푼다. 격자나 시간 간격이 만든 감쇠가 없다.
사용: python verify/enso.py [mu ...]   → 성장률[1/년]과 주기[년]를 JSON으로 출력
"""
import sys, json
import numpy as np

DAY, YR = 86400.0, 365 * 86400.0
P = dict(H=150.0, c=2.5, beta=2.28e-11, rho=1025.0, r=1 / (2.5 * YR), L=1.5e7, eps=1 / (60 * DAY), gE=0.15,
         x0=0.5, Lx=0.15, Ly=9e5, yav=2e5, N=15)


def hermite(M, y):
    f = np.zeros((M, y.size)); f[0] = np.pi ** -0.25 * np.exp(-y * y / 2); f[1] = np.sqrt(2) * y * f[0]
    for n in range(1, M - 1): f[n + 1] = np.sqrt(2 / (n + 1)) * y * f[n] - np.sqrt(n / (n + 1)) * f[n - 1]
    return f


class Model:
    def __init__(s, nx=3000, **kw):
        p = s.p = {**P, **kw}; s.n = n = np.arange(1, 2 * p['N'], 2); Re = np.sqrt(p['c'] / p['beta'])
        y = np.linspace(-16, 16, 16001); w = y[1] - y[0]; psi = hermite(2 * p['N'] + 1, y)
        tau = psi @ np.exp(-(y * Re / p['Ly']) ** 2) * w; box = np.abs(y * Re) <= p['yav']; av = psi[:, box].mean(1); I = psi.sum(1) * w
        k = 1 / (p['rho'] * p['H'] * p['c'])                                  # 응력 → q의 강제 [1/s / (N/m²)]
        s.F0 = k * tau[0]; s.Fn = k * (n * tau[n + 1] - np.sqrt(n * (n + 1)) * tau[n - 1]) / (2 * n + 1)
        s.h0 = 0.5 * av[0]; s.hn = 0.5 * (av[n + 1] + np.sqrt((n + 1) / n) * av[n - 1])
        s.e = np.ones(n.size); s.e[0] = np.sqrt(0.5)                          # 동쪽 벽 u = 0: R_n = e_n q0(L)
        for i in range(1, n.size): m = n[i - 1]; s.e[i] = s.e[i - 1] * np.sqrt((m + 2) / (m + 3))
        s.west = I[n - 1] / np.sqrt(n * (n + 1)) / I[0]                       # 서쪽 벽 ∫u dy = 0: q0(0) = Σ west_n R_n(0)
        s.x = (np.arange(nx) + 0.5) * p['L'] / nx; s.dx = p['L'] / nx; X = s.x / p['L']
        s.A = np.exp(-((X - p['x0']) / p['Lx']) ** 2); s.gam = p['eps'] * p['gE'] * 0.5 * (1 + np.tanh((X - 0.5) / 0.1))
        s.box = (X > 0.6) & (X < 0.9)

    def heq(s, lam):
        """단위 응력 A(x)·exp(λt)에 대한 적도 수온약층 편차 [m]"""
        p, x, dx = s.p, s.x, s.dx; k = (lam + p['r']) / p['c']; L = p['L']
        def march(f, k):                                                       # q' = -k q + f, q(0) = 0, 셀 중심 값과 끝 값
            e = np.exp(-k * dx); src = f * -np.expm1(-k * dx) / k; q = np.zeros(f.size, complex); a = 0j
            hs = -np.expm1(-k * dx / 2) / k; hf = np.exp(-k * dx / 2)
            for i in range(f.size): q[i] = a * hf + f[i] * hs; a = a * e + src[i]
            return q, a
        K, KL = march(s.F0 / p['c'] * s.A, k); Kh, KhL = np.exp(-k * x), np.exp(-k * L)
        num, den, parts = 0, 1, []
        for i, n in enumerate(s.n):
            m = 2 * n + 1; q, a = march(s.Fn[i] * m / p['c'] * s.A[::-1], k * m); hom = np.exp(-k * m * (L - x)); homL = np.exp(-k * m * L)
            num += s.west[i] * (a + s.e[i] * KL * homL); den -= s.west[i] * s.e[i] * KhL * homL; parts.append((q[::-1], hom))
        a0 = num / den; h = s.h0 * (K + a0 * Kh); qL = KL + a0 * KhL
        for i, (q, hom) in enumerate(parts): h = h + s.hn[i] * (q + s.e[i] * qL * hom)
        return p['H'] * h

    def G(s, lam): return (s.gam * s.heq(lam))[s.box].mean() / (lam + s.p['eps'])

    def modes(s, mu, starts=None):
        """성장률이 큰 순서의 (성장률 1/년, 주기 년; 0은 진동 없음)"""
        out = []
        for g in (starts or [(a, w) for a in (-.3, .3, 1.2) for w in (0, .8, 1.5, 2.2, 3.5)]):
            z = (g[0] + 1j * g[1]) / YR; d = 1e-4 / YR
            for _ in range(40):
                f = 1 - mu * s.G(z); df = -mu * (s.G(z + d) - s.G(z - d)) / (2 * d); st = f / df; m = abs(st) * YR; st *= min(1, 0.4 / max(m, 1e-9)); z -= st
                if m < 1e-8 or abs(z) * YR > 12: break
            if m < 1e-6 and z.real * YR > -0.4 * 2: 
                w = abs(z.imag) * YR; r = (round(z.real * YR, 4), round(2 * np.pi / w, 3) if w > 0.05 else 0)
                if not any(abs(r[0] - o[0]) < 2e-3 and abs(r[1] - o[1]) < 2e-2 for o in out): out.append(r)
        return sorted(out, reverse=True)


def steady(nx=3000, n=150, tau=0.03, **kw):
    """일정한 바람에 대한 정상 상태의 적도 수온약층 [m], n칸 평균"""
    return (tau * Model(nx=nx, **kw).heq(0j).real).reshape(n, -1).mean(1)


def balance():
    """마찰이 거의 없고 바람이 남북으로 넓을 때 바람 중심의 g′∂h/∂x를 τ/(ρ₀H)로 나눈 값"""
    M = Model(nx=3000, N=40, Ly=3e6, r=1 / (1000 * YR)); h = M.heq(0j).real; p = M.p; i = np.argmax(M.A); j = slice(i - 50, i + 51)
    return np.polyfit(M.x[j], h[j], 1)[0] * p['c'] ** 2 / p['H'] * p['rho'] * p['H'] / M.A[j].mean()


def longwave(years=4):
    """장파 근사의 위상속도 c/(2n+1)을 근사하지 않은 분산관계의 장파 해와 비교한 상대 오차의 최댓값 (n = 1~9)"""
    c, b, w = P['c'], P['beta'], 2 * np.pi / (years * YR); e = []
    for n in range(1, 10):                                     # k² + (β/ω)k + (2n+1)β/c − ω²/c² = 0, 서진하는 파는 k < 0
        B, C = b / w, (2 * n + 1) * b / c - (w / c) ** 2; k = -2 * C / (B + np.sqrt(B * B - 4 * C)); e.append(abs(w / k / (-c / (2 * n + 1)) - 1))
    return max(e)


if __name__ == '__main__':
    M = Model(nx=1500)
    print(json.dumps(dict(modes={a: M.modes(float(a))[0] for a in sys.argv[1:] or ['0.018', '0.022', '0.024']}, steady=steady().tolist(), balance=balance(), longwave=longwave())))
