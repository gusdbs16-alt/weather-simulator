"""전선 형성 (명세 16)의 기준 계산.

eig: 선형화한 2차원 비정역학 Boussinesq Eady 문제의 정상 모드를 체비셰프 배치법으로 푼다.
  변수 [ψ, η, v, b] (각각 z의 체비셰프 점 N+1개), 섭동 ∝ exp(ikx + st).
    0     = (D² − k²)ψ − η
    s η = −ikUη + κD²η − νk⁸η + fDv − ikb
    s v = −fDψ − ikUv + κD²v − νk⁸v
    s b = ikN²ψ + fΛv − ikUb + κD²b − νk⁸b        (−N²w, w = −ikψ)
  경계 (z = 0, H): ψ = 0. κ > 0이면 η = 0, Dv = 0, Db = 0을 그 식의 끝 행에 넣는다. κ = 0이면 ψ = 0만 둔다.
사용: python verify/frontogenesis.py modes <출력 json>   (화면 모델의 처음 상태, U_H = 10, 15, 20, 25 m/s)
      python verify/frontogenesis.py eig <입력 json> <출력 json>   (검증 표용 고유값)
      python verify/frontogenesis.py run <U_H> <θ′₀> <일수>   (독립 비선형 코드, 하루마다 지표 b′ − 평균을 출력)
"""
import sys, json
from pathlib import Path
import numpy as np
from scipy.linalg import eig

F0, N0, H, LX, KAPPA = 1e-4, 0.01, 1e4, 4e6, 5.0
K1 = 2 * np.pi / LX
KMAX = 85 * K1
NU = 1 / (10800 * KMAX ** 8)


def cheb(n):
    """Trefethen의 체비셰프 미분 행렬. x_j = cos(πj/n), j = 0..n"""
    x = np.cos(np.pi * np.arange(n + 1) / n)
    c = np.hstack([2, np.ones(n - 1), 2]) * (-1) ** np.arange(n + 1)
    X = np.tile(x, (n + 1, 1)).T
    D = np.outer(c, 1 / c) / (X - X.T + np.eye(n + 1))
    D -= np.diag(D.sum(axis=1))
    return D, x


def modes(UH, n=64, kappa=KAPPA, nu=NU, f=F0, N=N0, k=K1, inviscid=False):
    """고유값(성장률 실수부가 큰 순)과 고유벡터. z = H(1 − x)/2 (j = 0이 지표)"""
    D, x = cheb(n)
    z = H * (1 - x) / 2
    Dz = -2 / H * D
    D2 = Dz @ Dz
    I = np.eye(n + 1)
    Z = np.zeros_like(I)
    lam = UH / H
    U = np.diag(lam * z)
    damp = -nu * k ** 8 * I
    adv = -1j * k * U + damp + (0 if inviscid else kappa * D2)
    A = np.block([
        [D2 - k ** 2 * I, -I, Z, Z],
        [Z, adv, f * Dz, -1j * k * I],
        [-f * Dz, Z, adv, Z],
        [1j * k * N ** 2 * I, Z, f * lam * I, adv]]).astype(complex)
    B = np.block([[Z, Z, Z, Z], [Z, I, Z, Z], [Z, Z, I, Z], [Z, Z, Z, I]]).astype(complex)
    m = n + 1
    ends = [0, n]
    for j in ends:  # ψ = 0
        A[j, :] = 0; A[j, j] = 1
    if not inviscid:
        for j in ends:
            r = m + j; A[r, :] = 0; B[r, :] = 0; A[r, m + j] = 1          # η = 0
            r = 2 * m + j; A[r, :] = 0; B[r, :] = 0; A[r, 2 * m:3 * m] = Dz[j]  # ∂v/∂z = 0
            r = 3 * m + j; A[r, :] = 0; B[r, :] = 0; A[r, 3 * m:4 * m] = Dz[j]  # ∂b/∂z = 0
    w, V = eig(A, B)
    ok = np.isfinite(w) & (np.abs(w) < 1e-2)
    w, V = w[ok], V[:, ok]
    order = np.argsort(-w.real)
    return w[order], V[:, order], z


def eady(UH, f=F0, N=N0, k=K1):
    """준지균 Eady 성장률 [1/s]"""
    mu = k * N * H / f
    q = (1 / np.tanh(mu / 2) - mu / 2) * (mu / 2 - np.tanh(mu / 2))
    return f * UH / H / N * np.sqrt(max(q, 0))


def interp_cheb(vals, n, zq):
    """체비셰프 점의 값을 임의의 높이로 보간 (체비셰프 계수 전개)"""
    j = np.arange(n + 1)
    theta = np.pi * j / n
    w = np.ones(n + 1); w[0] = w[-1] = 0.5
    coef = np.array([2 / n * np.sum(w * vals * np.cos(m * theta)) for m in range(n + 1)])
    coef[0] /= 2; coef[-1] /= 2
    xq = 1 - 2 * np.asarray(zq) / H
    return np.polynomial.chebyshev.chebval(xq, coef)


def mode_profile(UH, n=64, nz=65):
    """화면 모델의 처음 상태: 지표 b의 복소 진폭이 1 (실수)이 되게 맞춘 ψ, v, b [b 1 m/s²당] (균일 nz면)"""
    w, V, z = modes(UH, n)
    m = n + 1
    v = V[:, 0]
    s = 1 / v[3 * m]  # 지표 b = 1
    v = v * s
    zq = np.linspace(0, H, nz)
    out = {'UH': UH, 'sigma': [w[0].real, w[0].imag], 'nz': nz}
    for name, i in [('psi', 0), ('v', 2), ('b', 3)]:
        q = interp_cheb(v[i * m:(i + 1) * m], n, zq)
        if name == 'psi':
            q[0] = q[-1] = 0
        out[name] = [list(map(float, q.real)), list(map(float, q.imag))]
    return out


class Model:
    """독립 구현 (NumPy). 명세 16의 방정식·격자·시간 적분을 JS 코드를 보지 않고 다시 쓴 것.
    스펙트럼 배열의 모양은 (nz, nx). η는 내부 면만 의미가 있고 경계 행은 0으로 둔다."""

    def __init__(self, UH, th0, mode, nx=256, nz=65, dt=100.0, kappa=KAPPA, nu_hours=3.0):
        self.nx, self.nz, self.dt, self.kappa = nx, nz, dt, kappa
        self.dz = H / (nz - 1)
        self.lam = UH / H
        self.z = np.arange(nz) * self.dz
        m = np.fft.fftfreq(nx, 1.0 / nx)
        self.k = 2 * np.pi * m / LX
        cut = (nx - 1) // 3
        self.mask = (np.abs(m) <= cut).astype(float)
        kmax = 2 * np.pi * cut / LX
        self.nu = 1 / (nu_hours * 3600) / kmax ** 8 if nu_hours else 0.0
        self.E = np.exp(-self.nu * self.k ** 8 * dt / 2)
        A = 9.81 * th0 / 300.0
        s = (mode['nz'] - 1) // (nz - 1)
        cpx = lambda q: (np.array(q[0]) + 1j * np.array(q[1]))[::s]
        self.v = np.zeros((nz, nx), complex); self.b = np.zeros((nz, nx), complex); psi = np.zeros((nz, nx), complex)
        for arr, src in ((self.v, mode['v']), (self.b, mode['b']), (psi, mode['psi'])):
            c = cpx(src)
            arr[:, 1] = 0.5 * A * c
            arr[:, nx - 1] = 0.5 * A * np.conj(c)
        self.eta = np.zeros((nz, nx), complex)
        self.eta[1:-1] = (psi[2:] - 2 * psi[1:-1] + psi[:-2]) / self.dz ** 2 - self.k ** 2 * psi[1:-1]

    def psi(self, eta):
        """내부 면에서 (D_zz − k²)ψ = η, 경계 ψ = 0. 파수마다 삼중대각 (Thomas, 모든 파수를 한꺼번에)"""
        nz, a = self.nz, 1 / self.dz ** 2
        diag = -2 * a - self.k ** 2
        n = nz - 2
        c = np.zeros((n, self.nx)); d = np.zeros((n, self.nx), complex)
        den = diag.copy()
        c[0] = a / den; d[0] = eta[1] / den
        for j in range(1, n):
            den = diag - a * c[j - 1]
            c[j] = a / den
            d[j] = (eta[j + 1] - a * d[j - 1]) / den
        out = np.zeros((nz, self.nx), complex)
        out[n] = d[n - 1]
        for j in range(n - 2, -1, -1):
            out[j + 1] = d[j] - c[j] * out[j + 2]
        return out

    def dzc(self, q):
        """연직 중앙 차분 (내부 면). 경계 행은 0"""
        o = np.zeros_like(q); o[1:-1] = (q[2:] - q[:-2]) / (2 * self.dz); return o

    def grid(self, q):
        return np.fft.ifft(q, axis=1).real * self.nx

    def spec(self, a):
        return np.fft.fft(a, axis=1) / self.nx * self.mask

    def rhs(self, eta, v, b):
        nz, dz, k, f, N2, lam, kap = self.nz, self.dz, self.k, F0, N0 ** 2, self.lam, self.kappa
        ps = self.psi(eta)
        u = self.dzc(ps)
        u[0] = (4 * ps[1] - ps[2]) / (2 * dz)
        u[-1] = (ps[-3] - 4 * ps[-2]) / (2 * dz)
        w = -1j * k * ps
        ik = 1j * k
        ug, wg = self.grid(u), self.grid(w)
        wg[0] = 0; wg[-1] = 0
        # 비선형 이류
        ez = np.zeros_like(eta); ez[1:-1] = (eta[2:] - eta[:-2]) / (2 * dz)  # η 경계값 0
        ne = -(ug * self.grid(ik * eta) + wg * self.grid(ez)); ne[0] = 0; ne[-1] = 0
        nv = -(ug * self.grid(ik * v) + wg * self.grid(self.dzc(v)))
        nb = -(ug * self.grid(ik * b) + wg * self.grid(self.dzc(b)))
        Ne, Nv, Nb = self.spec(ne), self.spec(nv), self.spec(nb)
        U = (lam * self.z)[:, None]

        def lap(q):
            o = np.empty_like(q)
            o[1:-1] = q[2:] - 2 * q[1:-1] + q[:-2]
            o[0] = 2 * (q[1] - q[0]); o[-1] = 2 * (q[-2] - q[-1])
            return o * kap / dz ** 2

        le = np.zeros_like(eta); le[1:-1] = (eta[2:] - 2 * eta[1:-1] + eta[:-2]) * kap / dz ** 2
        de = Ne - ik * U * eta + f * self.dzc(v) - ik * b + le
        de[0] = 0; de[-1] = 0
        dv = Nv - ik * U * v - f * u + lap(v)
        db = Nb - ik * U * b + f * lam * v + 1j * k * N2 * ps + lap(b)
        return de * self.mask, dv * self.mask, db * self.mask

    def step(self):
        E, dt = self.E, self.dt
        q = (self.eta, self.v, self.b)
        k1 = self.rhs(*q)
        k2 = self.rhs(*[E * (a + 0.5 * dt * c) for a, c in zip(q, k1)])
        k3 = self.rhs(*[E * a + 0.5 * dt * c for a, c in zip(q, k2)])
        k4 = self.rhs(*[E * (E * a + dt * c) for a, c in zip(q, k3)])
        self.eta, self.v, self.b = [E * E * a + dt / 6 * (E * E * c1 + 2 * E * (c2 + c3) + c4) for a, c1, c2, c3, c4 in zip(q, k1, k2, k3, k4)]


def run(UH, th0, days, nx=256, nz=65, dt=100.0):
    mode = next(m for m in json.load(open(Path(__file__).parent.parent / 'web/sims/frontogenesis/mode.json'))['modes'] if m['UH'] == UH)
    M = Model(UH, th0, mode, nx, nz, dt)
    per = int(round(86400 / dt))
    out = {}
    for d in range(1, days + 1):
        for _ in range(per):
            M.step()
        sb = M.grid(M.b)[0]
        out[d] = list(map(float, sb - sb.mean()))
    return out


def main():
    cmd = sys.argv[1]
    if cmd == 'modes':
        json.dump({'note': '명세 16 처음 상태. 지표 b′의 복소 진폭 1 m s⁻², 값 = Re(q̂ e^{ik₁x}). 129면(Δz = 78.125 m)이며 65면 격자는 한 면씩 건너 쓴다', 'modes': [mode_profile(u, nz=129) for u in (10, 15, 20, 25)]}, open(sys.argv[2], 'w'))
    elif cmd == 'eig':
        q = json.load(open(sys.argv[2]))
        res = {}
        for UH in q.get('UH', [10, 20, 25]):
            g64 = modes(UH, 64)[0][0]
            g96 = modes(UH, 96)[0][0]
            ginv = modes(UH, 64, inviscid=True)[0][0]
            res[str(UH)] = {'s64': [g64.real, g64.imag], 's96': [g96.real, g96.imag], 'inviscid': [ginv.real, ginv.imag], 'eady': eady(UH)}
        UHq = N0 / 100 * H  # Ri = 10⁴
        gq = modes(UHq, 64, inviscid=True)[0][0]
        res['qg'] = {'UH': UHq, 's': [gq.real, gq.imag], 'eady': eady(UHq)}
        json.dump(res, open(sys.argv[3], 'w'))
    elif cmd == 'run':
        UH, th0, days = float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
        print(json.dumps({'snaps': run(int(UH), th0, days)}))
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    main()
