"""산악파 선형 정상해 (명세 19). 이 모델과 다른 방법으로 푼 참조 해.

선형화한 완전 압축성 방정식(정상, 무점성)을 파수마다 연직 상미분방정식으로 풀고(위에서 복사 조건, 아래에서 w' = U dh/dx)
푸리에 적분으로 합성한다. 적분 경로를 실수축 아래(k - i eps)로 옮겨 풍하측에만 갇힌파가 생기는 해(약한 감쇠의 극한)를 고른다.
입력(JSON 파일 이름 또는 표준 입력): {U0, S, zs, N, th0, h, a, x: [...], z: [...], ztop?}  출력: {w, u, th, p: [z][x], rho: [z], err}
"""
import sys, json
import numpy as np

G, CP, RD, CV, P0 = 9.81, 1004.0, 287.0, 717.0, 1e5


class Base:
    def __init__(s, U0, S, zs, N, th0):
        s.U0, s.S, s.zs, s.N2, s.th0 = U0, S, zs, N * N, th0

    def __call__(s, z):
        th = s.th0 * np.exp(s.N2 * z / G)
        pi = 1 - G * G / (CP * s.th0 * s.N2) * (1 - np.exp(-s.N2 * z / G))
        rho = P0 * pi ** (CV / RD) / (RD * th)
        return s.U0 + s.S * min(z, s.zs), (s.S if z < s.zs else 0.0), rho, CP / CV * RD * th * pi, th


def solve(b, k, z, ztop, dz=25.0):
    """k: 복소 파수 배열. W = rho w', p'을 z(오름차순)에서 돌려준다. 정규화: W(0) = rho(0) i k U(0)"""
    def mat(zz):
        U, Uz, rho, c2, _ = b(zz); D = 1j * k * U
        # d/dz [p, W]
        return -G / c2, -(D + b.N2 / D), -D / c2 - k * k / D, Uz / U - b.N2 / G

    def rhs(zz, p, W):
        a11, a12, a21, a22 = mat(zz)
        return a11 * p + a12 * W, a21 * p + a22 * W

    a11, a12, a21, a22 = mat(ztop)
    tr, det = a11 + a22, a11 * a22 - a12 * a21
    r = np.sqrt(tr * tr / 4 - det + 0j)
    r = np.where(r.real > 0, -r, r)          # 실수축 아래 경로에서는 위로 나가는 파가 위로 갈수록 준다
    lam = tr / 2 + r
    p, W = a12 * np.ones_like(k), (lam - a11) * np.ones_like(k)
    n = int(round(ztop / dz)); hz = ztop / n
    P = np.empty((n + 1, k.size), complex); Q = np.empty_like(P); P[n], Q[n] = p, W
    for j in range(n, 0, -1):
        zz = j * hz; e = 1e-9 * hz           # U_z가 끊어지는 높이는 격자점에 두고 한쪽 값을 쓴다
        p, W = P[j], Q[j]
        k1 = rhs(zz - e, p, W); k2 = rhs(zz - hz / 2, p - hz / 2 * k1[0], W - hz / 2 * k1[1])
        k3 = rhs(zz - hz / 2, p - hz / 2 * k2[0], W - hz / 2 * k2[1]); k4 = rhs(zz - hz + e, p - hz * k3[0], W - hz * k3[1])
        P[j - 1] = p - hz / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]); Q[j - 1] = W - hz / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
    U, _, rho, _, _ = b(0.0); s = rho * 1j * k * U / Q[0]
    zg = np.arange(n + 1) * hz; out = []
    for A in (P, Q):
        j = np.clip((z / hz).astype(int), 0, n - 1); f = (z - zg[j]) / hz
        out.append(((1 - f)[:, None] * A[j] + f[:, None] * A[j + 1]) * s)
    return out, np.abs(Q[0] / (np.abs(Q).max(0) + 1e-300))


def fields(c, nk=3000, eps=None, dz=25.0):
    b = Base(c['U0'], c.get('S', 0), c.get('zs', 1e4), c.get('N', 0.01), c.get('th0', 288.0))
    x, z, a, h = np.asarray(c['x'], float), np.asarray(c['z'], float), c['a'], c['h']
    eps = eps or min(0.15 / a, 3e-5); kmax = 16 / a
    t = (np.arange(nk) + 0.5) / nk                                      # 작은 k에 점을 모은다
    s = kmax * t ** 2; ds = 2 * kmax * t / nk; s0 = eps
    k = s - 1j * eps * (1 - np.exp(-s / s0)); dk = ds * (1 - 1j * eps / s0 * np.exp(-s / s0))
    (P, W), _ = solve(b, k, z, c.get('ztop', 20e3), dz)
    H = h * a * np.exp(-k * a) * dk
    E = np.exp(1j * np.outer(k, x)); o = {n: [] for n in ('w', 'u', 'th', 'p')}
    for j, zz in enumerate(z):
        U, Uz, rho, _, th = b(zz); D = 1j * k * U; w = W[j] / rho
        for n, q in (('w', w), ('u', -(1j * k * P[j] + Uz * W[j]) / (rho * D)), ('th', -th * b.N2 / G * w / D), ('p', P[j])):
            o[n].append(((q * H) @ E).real)
    return {n: np.array(v) for n, v in o.items()}, b


if __name__ == '__main__':
    c = json.load(open(sys.argv[1]) if len(sys.argv) > 1 else sys.stdin); f, b = fields(c)
    f2, _ = fields(c, nk=6000, eps=0.6 * min(0.15 / c['a'], 3e-5), dz=12.5)  # 경로와 분해능을 바꾼 해와의 차이
    err = {n: float(np.linalg.norm(f[n] - f2[n]) / np.linalg.norm(f2[n])) for n in f}
    print(json.dumps({**{n: v.tolist() for n, v in f2.items()}, 'err': err, 'rho': [b(zz)[2] for zz in c['z']]}))
