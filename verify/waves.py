"""로스비파·온대저기압의 독립 검증. JS 코드와 식을 공유하지 않는다.
구면: scipy의 르장드르 함수와 그 미분을 점마다 계산. 준지균: 행렬 고유값과 전체 장의 numpy FFT 미분.
사용: python verify/waves.py <입력.json> <출력.json>
"""
import json
import sys

import numpy as np
from scipy.special import sph_legendre_p

A, OM, G = 6.371e6, 7.292e-5, 9.81


class Harm:
    """경도–가우스 위도 격자에서 구면조화 분석·합성 (점별 르장드르 행렬)."""

    def __init__(self, lat, nlon, T):
        self.mu, self.w = np.polynomial.legendre.leggauss(len(lat))
        assert np.allclose(np.arcsin(self.mu), np.radians(lat), atol=1e-12)
        self.th, self.T, self.lam = np.arccos(self.mu), T, 2 * np.pi * np.arange(nlon) / nlon
        self.P, self.dP = {}, {}
        for m in range(T + 1):
            q = [sph_legendre_p(n, m, self.th, diff_n=1) for n in range(m, T + 1)]
            self.P[m], self.dP[m] = np.array([x[0] for x in q]), np.array([x[1] for x in q])

    def analyse(self, g):  # 경도는 직접 합(FFT 없이)
        c = {}
        for m in range(self.T + 1):
            fm = g @ np.exp(-1j * m * self.lam) * 2 * np.pi / len(self.lam)
            c[m] = (self.P[m] * self.w) @ fm
        return c

    def synth(self, c, kind=""):  # kind: "" 값, "l" ∂/∂λ, "t" ∂/∂θ(여위도)
        o = np.zeros((len(self.mu), len(self.lam)))
        for m, a in c.items():
            prof = a @ (self.dP[m] if kind == "t" else self.P[m])
            o += (1 if m == 0 else 2) * np.real(np.outer(prof * (1j * m if kind == "l" else 1), np.exp(1j * m * self.lam)))
        return o

    def lap(self, c, inv=False):
        o = {}
        for m, a in c.items():
            N = np.arange(m, self.T + 1) * np.arange(m + 1, self.T + 2.0)
            o[m] = np.where(N > 0, -a * A * A / np.where(N > 0, N, 1), 0) if inv else -a * N / A / A
        return o


def mountain(h0, lat, lon):
    x = np.array([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])
    c = np.array([0, np.sqrt(0.5), np.sqrt(0.5)])
    d = A * np.arccos(np.clip(np.tensordot(c, x, 1), -1, 1))
    return h0 * np.exp(-((d / 1.5e6) ** 2))


def sphere(q):
    h = Harm(q["lat"], 128, 42)
    lat, lon = np.meshgrid(np.pi / 2 - h.th, h.lam, indexing="ij")
    f = 2 * OM * np.sin(lat)
    out = {}
    # 시험 6: 순간 변화율 −(1/(a² sinθ)) [ψ_θ... ] 를 점마다 미분으로
    z = h.analyse(np.array(q["tend_zeta"]).reshape(64, 128))
    F = h.analyse(f * mountain(q["tend_h"], lat, lon) / 1e4)
    psi = h.lap(z, inv=True)
    s = np.sin(h.th)[:, None]
    u, v = h.synth(psi, "t") / A, h.synth(psi, "l") / (A * s)     # u = −ψ_φ/a = +ψ_θ/a
    qq = {m: z[m] + F[m] for m in z}
    dqx, dqy = h.synth(qq, "l") / (A * s), -h.synth(qq, "t") / A + 2 * OM * s / A
    out["tend"] = h.synth(h.analyse(-(u * dqx + v * dqy))).ravel().tolist()
    # 시험 9: 낮은 산의 정상 선형 응답
    F = h.analyse(f * mountain(q["lin_h"], lat, lon) / 1e4)
    al, r, nu = q["lin_U"] / A, q["lin_r"], q["lin_nu"]
    p = {}
    for m, a in F.items():
        n = np.arange(m, 43)
        N = np.where(n > 0, n * (n + 1.0), 1)
        zz = -1j * m * al * a / (1j * m * (al - 2 * (OM + al) / N) + r + nu * (N / A / A) ** 2)
        p[m] = np.where(n > 0, -zz * A * A / N, 0)
    out["lin_psi"] = h.synth(p).ravel().tolist()
    return out


def eig2(k, l, U1, beta, F, r):
    """균일 시어의 2×2 문제. ψ ~ exp(ik(x−ct))"""
    K = k * k + l * l
    M = np.array([[-(K + F), F], [F, -(K + F)]], complex)            # q = Mψ
    L = np.array([[U1 * M[0, 0] + beta + F * U1, U1 * M[0, 1]], [0, beta - F * U1]], complex)
    L[1, 1] += 1j * r * K / k                                            # ∂q₂/∂t = … + rK²ψ₂, ∂/∂t = −ikc
    w, V = np.linalg.eig(np.linalg.solve(M, L))
    i = np.argmax(w.imag) if np.ptp(w.imag) > 1e-9 else np.argmax(w.real)
    return k * w[i].imag, w[i].real, V[:, i] / V[1, i]


def jet(q):
    n, Ly = 128, q["Ly"]
    y = np.arange(n) * Ly / n
    ka = (Ly / (2 * np.pi * q["Lj"])) ** 2
    U = q["dU"] * np.exp(ka * (np.cos(2 * np.pi * (y - Ly / 2) / Ly) - 1))
    l = 2 * np.pi * np.fft.fftfreq(n, 1 / n) / Ly
    E = np.fft.fft(np.eye(n), axis=0)
    D2 = np.real(np.fft.ifft(-(l ** 2)[:, None] * E, axis=0))
    I, F, b, r, k = np.eye(n), q["F"], q["beta"], q["r"], q["k"]
    Uyy = D2 @ U
    Z = D2 - k * k * I
    M = np.block([[Z - F * I, F * I], [F * I, Z - F * I]]).astype(complex)
    L = np.block([[np.diag(U) @ (Z - F * I) + np.diag(b - Uyy + F * U), np.diag(U) * F], [0 * I, np.diag(b - F * U)]]).astype(complex)
    L[n:, n:] += r * Z / (1j * k)                                       # −r∇²ψ₂
    w, V = np.linalg.eig(np.linalg.solve(M, L))
    i = np.argmax(w.imag)
    v = V[:, i]
    ph = -np.degrees(np.angle(v[[n + n // 2, n // 2]]))                  # 기압골(마루)의 위상: 하층, 상층
    return dict(sigma=k * w[i].imag, c=w[i].real, tilt=float((ph[0] - ph[1] + 540) % 360 - 180), re=v.real.tolist(), im=v.imag.tolist())


def qg_tend(q):
    """전체 장(기본류 + 섭동)으로 ∂q/∂t. 선형항을 나누지 않고 −U″도 미분으로 얻는다."""
    n, Lx, Ly, F = q["n"], q["Lx"], q["Ly"], q["F"]
    kx, ky = 2 * np.pi * np.fft.fftfreq(n, 1 / n) / Lx, 2 * np.pi * np.fft.fftfreq(n, 1 / n) / Ly
    KX, KY = np.meshgrid(kx, ky)
    y = np.arange(n) * Ly / n
    ka = (Ly / (2 * np.pi * q["Lj"])) ** 2
    U = np.repeat((q["dU"] * np.exp(ka * (np.cos(2 * np.pi * (y - Ly / 2) / Ly) - 1)))[:, None], n, 1)
    dx = lambda a: np.real(np.fft.ifft2(1j * KX * np.fft.fft2(a)))
    dy = lambda a: np.real(np.fft.ifft2(1j * KY * np.fft.fft2(a)))
    p1, p2 = (np.array(q[k]).reshape(n, n) for k in ("p1", "p2"))
    u1, v1, u2, v2 = U - dy(p1), dx(p1), -dy(p2), dx(p2)                 # 전체 바람
    z1, z2 = dx(v1) - dy(u1), dx(v2) - dy(u2)                           # 전체 상대와도
    # 전체 q = ζ ∓ F(Ψ₁−Ψ₂) + βy. 기본 Ψ₁은 주기가 아니므로 경도만 −U로 넣는다
    g1 = dx(z1 - F * (p1 - p2)), dy(z1) - F * (dy(p1 - p2) - U) + q["beta"]
    g2 = dx(z2 + F * (p1 - p2)), dy(z2) + F * (dy(p1 - p2) - U) + q["beta"]
    t1, t2 = -(u1 * g1[0] + v1 * g1[1]), -(u2 * g2[0] + v2 * g2[1]) - q["r"] * z2
    mx, my = np.meshgrid(np.abs(np.fft.fftfreq(n, 1 / n)), np.abs(np.fft.fftfreq(n, 1 / n)))
    cut = (mx <= (n - 1) // 3) & (my <= (n - 1) // 3)
    return [np.real(np.fft.ifft2(cut * np.fft.fft2(t))).ravel().tolist() for t in (t1, t2)]


if __name__ == "__main__":
    q, o = json.load(open(sys.argv[1])), {}
    if "sphere" in q:
        o["sphere"] = sphere(q["sphere"])
    if "shear" in q:
        o["shear"] = []
        for a in q["shear"]:
            s, c, v = eig2(a["k"], 0.0, a["dU"], a["beta"], a["F"], a["r"])
            o["shear"].append(dict(sigma=s, c=c, v1=[v[0].real, v[0].imag]))
    if "jet" in q:
        o["jet"] = jet(q["jet"])
    if "qg_tend" in q:
        o["qg_tend"] = qg_tend(q["qg_tend"])
    json.dump(o, open(sys.argv[2], "w"))
