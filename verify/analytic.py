"""V4 교차 검증: JS와 독립적으로 쓴 Python 해석해·독립 솔버.
JS 쪽 해석해 식을 옮겨 쓰지 않고 다른 방법(수치 적분기, 고유함수 전개, 별도 유한차분 솔버)으로 구한다.
사용: node scripts/verify.mjs 가 tmp/*.json을 만든 뒤 자동으로 부른다.
"""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.integrate import solve_bvp
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import splu


def gravity_wave(x, t, Lx=60000.0, H=2000.0, N=0.02, amp=0.01, a=2000.0):
    """벽으로 닫힌 통로의 코사인 급수해 (JS는 무한 영역 푸리에 적분)."""
    n = np.arange(0, 240)
    k = n * np.pi / Lx
    xs = np.linspace(0, Lx, 12001)
    f = np.exp(-(((xs - Lx / 2) / a) ** 2))
    cn = np.array([np.trapezoid(f * np.cos(ki * xs), xs) for ki in k]) * 2 / Lx
    cn[0] /= 2
    sig = N * k / np.hypot(k, np.pi / H)
    return amp * (cn[:, None] * np.cos(np.outer(k, x)) * np.cos(sig * t)[:, None]).sum(0)


def ekman(z, nu=25.0, om=0.01):
    """선형 Ekman 층을 경계값 문제로 푼다. 바깥 흐름 대비 (u, v)."""
    def rhs(zz, y):
        u, du, v, dv = y
        return np.vstack([du, -2 * om * (v - 1) / nu, dv, 2 * om * u / nu])
    zz = np.linspace(0, 600, 400)
    s = solve_bvp(rhs, lambda a, b: [a[0], a[2], b[0], b[2] - 1], zz, np.vstack([0 * zz, 0 * zz, 1 - np.exp(-zz / 50), np.exp(-zz / 50) / 50]), max_nodes=20000)
    return s.sol(z)[0], s.sol(z)[2]


def vortex_chamber(Om, Re, noslip, nr=100, nz=80, t_end=60.0, dt=0.003, R=2.0):
    """독립 솔버: 비압축 축대칭 유선함수–와도–각운동량 (중앙/2차 풍상, SSP-RK3, 직접법 포아송).

    압축성 JS 솔버와 방정식, 변수, 격자, 시간 적분이 모두 다르다. 무차원.
    """
    r = R * (np.linspace(0, 1, nr + 1) ** 1.4)   # 축 근처가 촘촘한 절점 격자
    z = np.linspace(0, 1, nz + 1)
    if noslip:
        z = z ** 1.5
    Rr, Zz = np.meshgrid(r, z, indexing="ij")
    rb = np.hypot(Rr, Zz - 0.5)
    b = np.where(rb <= 0.5, 0.5 * (1 + np.cos(2 * np.pi * rb)), 0.0)
    nu = 1 / Re

    def d1(n, x):
        a, c = np.zeros(n + 1), np.zeros(n + 1)
        a[1:-1] = x[1:-1] - x[:-2]
        c[1:-1] = x[2:] - x[1:-1]
        return a, c
    ar, cr = d1(nr, r)
    az, cz = d1(nz, z)

    def dr(q):
        o = np.zeros_like(q)
        a, c = ar[1:-1, None], cr[1:-1, None]
        o[1:-1] = (a * a * q[2:] - c * c * q[:-2] + (c * c - a * a) * q[1:-1]) / (a * c * (a + c))
        return o

    def dz(q):
        o = np.zeros_like(q)
        a, c = az[None, 1:-1], cz[None, 1:-1]
        o[:, 1:-1] = (a * a * q[:, 2:] - c * c * q[:, :-2] + (c * c - a * a) * q[:, 1:-1]) / (a * c * (a + c))
        return o

    def lap2(q, ax):
        o = np.zeros_like(q)
        if ax == 0:
            a, c = ar[1:-1, None], cr[1:-1, None]
            o[1:-1] = 2 * (a * q[2:] - (a + c) * q[1:-1] + c * q[:-2]) / (a * c * (a + c))
        else:
            a, c = az[None, 1:-1], cz[None, 1:-1]
            o[:, 1:-1] = 2 * (a * q[:, 2:] - (a + c) * q[:, 1:-1] + c * q[:, :-2]) / (a * c * (a + c))
        return o

    def upw(q, vel, x, ax):
        """2차 풍상 기울기 (벽 옆은 1차)."""
        q = q if ax == 0 else q.T
        v = vel if ax == 0 else vel.T
        h = np.diff(x)[:, None]
        s = np.diff(q, axis=0) / h
        back, fwd = np.zeros_like(q), np.zeros_like(q)
        back[1:] = s
        back[2:] = s[1:] + (s[1:] - s[:-1]) * h[1:] / (h[1:] + h[:-1])
        fwd[:-1] = s
        fwd[:-2] = s[:-1] - (s[1:] - s[:-1]) * h[:-1] / (h[1:] + h[:-1])
        o = np.where(v > 0, back, fwd) * v
        return o if ax == 0 else o.T

    # ψ: u = -(1/r)∂ψ/∂z, w = (1/r)∂ψ/∂r, η = ∂u/∂z - ∂w/∂r
    idx = lambda i, k: i * (nz + 1) + k
    L = lil_matrix(((nr + 1) * (nz + 1),) * 2)
    for i in range(nr + 1):
        for k in range(nz + 1):
            m = idx(i, k)
            if i in (0, nr) or k in (0, nz):
                L[m, m] = 1
                continue
            a, c, e, f = ar[i], cr[i], az[k], cz[k]
            L[m, idx(i + 1, k)] += 2 / (c * (a + c)) - a / (c * (a + c)) / r[i]
            L[m, idx(i - 1, k)] += 2 / (a * (a + c)) + c / (a * (a + c)) / r[i]
            L[m, m] += -2 / (a * c) - (c - a) / (a * c) / r[i]
            L[m, idx(i, k + 1)] += 2 / (f * (e + f))
            L[m, idx(i, k - 1)] += 2 / (e * (e + f))
            L[m, m] += -2 / (e * f)
    lu = splu(L.tocsc())
    ri = np.where(Rr > 0, 1 / np.maximum(Rr, 1e-12), 0)

    def flow(eta):
        rhs = -Rr * eta
        rhs[0] = rhs[-1] = 0
        rhs[:, 0] = rhs[:, -1] = 0
        psi = lu.solve(rhs.ravel()).reshape(rhs.shape)
        u, w = -dz(psi) * ri, dr(psi) * ri
        u[:, 0] = 0 if noslip else -psi[:, 1] / z[1] * ri[:, 0]
        u[:, -1] = 0
        w[0] = 2 * psi[1] / r[1] ** 2
        w[-1] = 0
        return psi, u, w

    def walls(psi, eta, M):
        eta[0] = 0
        eta[1:-1, 0] = -2 * psi[1:-1, 1] / z[1] ** 2 * ri[1:-1, 0] if noslip else 0
        hz = z[-1] - z[-2]
        eta[1:-1, -1] = -2 * psi[1:-1, -2] / hz ** 2 * ri[1:-1, -1]
        hr = r[-1] - r[-2]
        eta[-1] = -2 * psi[-2] / hr ** 2 / R
        M[0] = 0
        M[-1] = Om * R * R
        M[:, -1] = Om * r ** 2
        M[:, 0] = Om * r ** 2 if noslip else (z[2] ** 2 * M[:, 1] - z[1] ** 2 * M[:, 2]) / (z[2] ** 2 - z[1] ** 2)

    def tend(eta, M):
        psi, u, w = flow(eta)
        walls(psi, eta, M)
        dE = -upw(eta, u, r, 0) - upw(eta, w, z, 1) + u * eta * ri + dz(M * M) * ri ** 3 - dr(b) \
            + nu * (lap2(eta, 0) + dr(eta) * ri - eta * ri ** 2 + lap2(eta, 1))
        dM = -upw(M, u, r, 0) - upw(M, w, z, 1) + nu * (lap2(M, 0) - dr(M) * ri + lap2(M, 1))
        return dE, dM, u, w
    eta, M = np.zeros_like(Rr), Om * Rr ** 2
    out = []
    n = int(round(t_end / dt))
    for it in range(1, n + 1):
        e0, m0 = eta, M
        e1, m1, u, w = tend(eta, M)
        eta, M = e0 + dt * e1, m0 + dt * m1
        e1, m1, _, _ = tend(eta, M)
        eta, M = 0.75 * e0 + 0.25 * (eta + dt * e1), 0.75 * m0 + 0.25 * (M + dt * m1)
        e1, m1, _, _ = tend(eta, M)
        eta, M = (e0 + 2 * (eta + dt * e1)) / 3, (m0 + 2 * (M + dt * m1)) / 3
        if it * dt > t_end - 10 and it % 50 == 0:
            v = M * ri - Om * Rr
            out.append([v.max(), w.max(), u.min(), w[0, np.searchsorted(z, 0.2)], w[0, np.searchsorted(z, 0.6)]])
            if not np.isfinite(out[-1][0]):
                raise FloatingPointError("발산")
    return np.mean(out, 0)



if __name__ == "__main__":
    tmp = Path(sys.argv[1])
    if len(sys.argv) > 2:  # 실험통 한 경우: Om noslip
        om, ns = float(sys.argv[2]), sys.argv[3] == "1"
        r = vortex_chamber(om, 1e4, ns)
        print(json.dumps(dict(zip(["vmax", "wmax", "umin", "w20", "w60"], map(float, r)))))
        sys.exit()
    d = json.loads((tmp / "profiles.json").read_text())
    x, q = np.array(d["gw"]["x"]), np.array(d["gw"]["q"])
    e = gravity_wave(x, 1500.0)
    prof = np.array(d["ekman"]["prof"])
    u, v = ekman(prof[:, 0])
    ref = d["ekman"]["vOut"]  # 층 위의 접선풍 [m/s]. prof와 같은 단위
    print(json.dumps({
        "gravity_wave_l2": float(np.sqrt(((q - e) ** 2).sum() / (e ** 2).sum())),
        "ekman_v": float(np.abs(prof[:, 1] / ref - v).max()),
        "ekman_u": float(np.abs(prof[:, 3] / ref - u).max()),
    }))
