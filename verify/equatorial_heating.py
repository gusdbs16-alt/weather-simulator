"""적도 가열 반응의 참조 해 (명세 docs/specs/17-equatorial-heating.md '합격 기준의 기준값').

전체 선형 천수 방정식의 정상해를 모델과 독립적으로 푼다. 동서는 주기 푸리에 급수(가열을 4,096등분해 FFT, 모드마다 따로 풂),
남북은 Δy_ref = 2L_y/N의 2차 중앙차분(v는 반 칸 엇갈림, y = ±L_y에서 v = 0), 남북 코리올리 항은 모델과 같은 에너지 보존 평균.
모델 격자점의 값은 동서로는 급수를 모델의 x 위치에서 직접 더하고, 남북으로는 같은 변수의 참조 격자 줄에서 3차 스플라인으로 보간한다.
장파 근사 해석해(Gill 1980)도 같은 점에서 계산한다 (명세의 식, E9 참고용).

사용: python equatorial_heating.py <입력 json> <출력 json>
입력: {"tau": 1/α [s], "a": 반대칭 비, "dx": 모델 격자 [m], "nref": 참조 남북 칸 수, "gill": bool}
출력: {"u": [[...]] (ny × nx, u점), "v": (ny + 1) × nx (v점), "p": ny × nx (φ점), "gill": {...} (요청 시), "check": 잔차}
"""
import json
import sys

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
from scipy.integrate import quad
from scipy.interpolate import CubicSpline

OMEGA, RE, C = 7.292e-5, 6.371e6, 50.0
BETA = 2 * OMEGA / RE
LS = np.sqrt(C / (2 * BETA))  # L* [m]
TS = 1 / np.sqrt(2 * BETA * C)  # T* [s]
LX, LY, U0 = 4e7, 8e6, 5.0
Q0, LH = U0 / LS, 2 * LS
NF = 4096  # 가열의 FFT 점 수


def F(x):
    """가열의 동서 구조 (솔버 좌표, 가열 중심 0), 주기 L_x로 접는다"""
    x = (np.asarray(x) + LX / 2) % LX - LX / 2
    return np.where(np.abs(x) < LH, np.cos(np.pi * x / (2 * LH)), 0.0)


def G(y, a):
    Y = y / LS
    return (1 + a * Y) * np.exp(-Y * Y / 4)


def operators(N, alpha, a):
    """남북 차분 연산자. 미지수 순서: u_0..u_{N-1}, p_0..p_{N-1}, v_1..v_{N-1}"""
    dy = 2 * LY / N
    yc = -LY + (np.arange(N) + 0.5) * dy
    yf = -LY + np.arange(N + 1) * dy
    f = BETA * yf
    nu, nv = N, N - 1
    iu, ip, iv = 0, N, 2 * N  # 블록 시작
    A0 = sp.lil_matrix((2 * N + nv, 2 * N + nv))
    B = sp.lil_matrix((2 * N + nv, 2 * N + nv))  # ∂/∂x → ik 의 계수 (k를 곱해 1j와 함께 더한다)
    for j in range(N):
        r = iu + j  # u 식: αu − ½(f_j v_j + f_{j+1} v_{j+1}) + ikφ = 0
        A0[r, iu + j] = alpha
        if 1 <= j <= N - 1:
            A0[r, iv + j - 1] += -0.5 * f[j]
        if 1 <= j + 1 <= N - 1:
            A0[r, iv + j] += -0.5 * f[j + 1]
        B[r, ip + j] = 1.0
        r = ip + j  # φ 식: αφ + c²(iku + (v_{j+1} − v_j)/dy) = −c²Q
        A0[r, ip + j] = alpha
        B[r, iu + j] = C * C
        if 1 <= j + 1 <= N - 1:
            A0[r, iv + j] += C * C / dy
        if 1 <= j <= N - 1:
            A0[r, iv + j - 1] += -C * C / dy
    for j in range(1, N):
        r = iv + j - 1  # v 식: αv + f_j ½(u_{j−1} + u_j) + (φ_j − φ_{j−1})/dy = 0
        A0[r, iv + j - 1] = alpha
        A0[r, iu + j - 1] += 0.5 * f[j]
        A0[r, iu + j] += 0.5 * f[j]
        A0[r, ip + j] += 1 / dy
        A0[r, ip + j - 1] += -1 / dy
    rhs = np.zeros(2 * N + nv)
    rhs[ip:ip + N] = -C * C * Q0 * G(yc, a)
    return A0.tocsc(), B.tocsc(), rhs, yc, yf


def reference(tau, a, dx, N):
    alpha = 1 / tau
    A0, B, rhs, yc, yf = operators(N, alpha, a)
    xs = np.arange(NF) * LX / NF
    Fh = np.fft.fft(F(xs)) / NF  # F(x) = Σ Fh_m e^{ik_m x}
    M = NF // 2 - 1  # 나이퀴스트 모드는 버린다 (계수 크기는 아래 check에 보고)
    nx, ny = round(LX / dx), round(2 * LY / dx)
    xc = (np.arange(nx) - nx / 2) * dx
    xu = xc - dx / 2
    ycm = -LY + (np.arange(ny) + 0.5) * dx
    yfm = -LY + np.arange(ny + 1) * dx
    Ru = np.zeros((M + 1, N), complex)
    Rp = np.zeros((M + 1, N), complex)
    Rv = np.zeros((M + 1, N + 1), complex)  # 벽의 v = 0 포함
    res = 0.0
    for m in range(M + 1):
        k = 2 * np.pi * m / LX
        A = (A0 + 1j * k * B).tocsc()
        s = spl.spsolve(A, rhs.astype(complex))
        res = max(res, np.abs(A @ s - rhs).max() / np.abs(rhs).max())
        Ru[m], Rp[m], Rv[m, 1:N] = s[:N], s[N:2 * N], s[2 * N:]
    w = np.full(M + 1, 2.0)
    w[0] = 1.0
    coef = w * Fh[:M + 1]

    def series(R, yr, ym, xm):
        Ri = CubicSpline(yr, R.real, axis=1)(ym) + 1j * CubicSpline(yr, R.imag, axis=1)(ym)  # (M + 1) × 모델 줄
        E = np.exp(1j * np.outer(2 * np.pi * np.arange(M + 1) / LX, xm))  # (M + 1) × 모델 x
        return np.real((Ri * coef[:, None]).T @ E)

    out = {"u": series(Ru, yc, ycm, xu), "v": series(Rv, yf, yfm, xc), "p": series(Rp, yc, ycm, xc)}
    out["check"] = {"residual": res, "nyquist": float(abs(Fh[NF // 2])), "f0": float(abs(Fh[0]))}
    return out, (xu, xc, ycm, yfm)


def gill(tau, a, pts):
    """장파 근사 해석해 (명세의 식). 주기 해는 지수 핵의 적분을 수치로 구한다"""
    xu, xc, ycm, yfm = pts
    eps = TS / tau
    LXd, H = LX / LS, LH / LS  # 무차원 주기와 가열 반폭

    def per(X, r, s):
        # −∫₀^{L} e^{−rξ}F(X + sξ)dξ / (1 − e^{−rL}); s = −1이면 켈빈(X − ξ), +1이면 로스비(X + ξ).
        # F가 0이 아닌 구간 X + sξ ∈ (nL − H, nL + H)에서만 적분한다
        out = np.empty_like(X)
        for k, Xn in enumerate(X):
            tot = 0.0
            for n in range(-2, 3):
                lo, hi = sorted((s * (n * LXd - H - Xn), s * (n * LXd + H - Xn)))
                lo, hi = max(lo, 0.0), min(hi, LXd)
                if hi > lo:
                    tot += quad(lambda xi: np.exp(-r * xi) * np.cos(np.pi * (Xn + s * xi - n * LXd) / (2 * H)), lo, hi, epsabs=1e-13, epsrel=1e-11)[0]
            out[k] = -tot / (1 - np.exp(-r * LXd))
        return out

    def fields(x, y):
        X = x / LS
        Y = (y / LS)[:, None]
        q0, q2, q3, Fx = per(X, eps, -1), per(X, 3 * eps, 1), per(X, 5 * eps, 1), F(x)
        e = np.exp(-Y * Y / 4)
        p = 0.5 * q0 * e + 0.5 * q2 * (Y * Y + 1) * e + a * 0.5 * q3 * Y ** 3 * e
        u = 0.5 * q0 * e + 0.5 * q2 * (Y * Y - 3) * e + a * 0.5 * q3 * (Y ** 3 - 6 * Y) * e
        v = (Fx + 4 * eps * q2) * Y * e + a * (Fx * Y * Y + 6 * eps * q3 * (Y * Y - 1)) * e
        return U0 * u, U0 * v, C * U0 * p

    u, _, _ = fields(xu, ycm)
    _, v, _ = fields(xc, yfm)
    _, _, p = fields(xc, ycm)
    return {"u": u, "v": v, "p": p}


def main():
    q = json.load(open(sys.argv[1]))
    out, pts = reference(q["tau"], q["a"], q["dx"], q["nref"])
    if q.get("gill"):
        out["gill"] = gill(q["tau"], q["a"], pts)
    conv = lambda o: {k: (conv(v) if isinstance(v, dict) else v.tolist() if hasattr(v, "tolist") else v) for k, v in o.items()}
    json.dump(conv(out), open(sys.argv[2], "w"))


if __name__ == "__main__":
    main()
