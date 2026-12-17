"""열기포(명세 07)의 독립 코드: 비탄성 방정식 ∇·(ρ̄u) = 0, 축대칭.
웹 솔버(완전 압축성, 보존형, 음파 분할)와 식의 꼴, 이류 형태, 기압 해법이 모두 다르다.
이류는 이류형 5차 풍상, 시간은 RK3, 단계마다 기압을 투영. 부력은 gθ′/θ̄.
사용: python verify/thermal.py <Δθ K> <a m> <Γ K/km> <K m²/s> <격자 m> <끝 시각 s> <출력 간격 s>  → JSON
"""
import sys, json
import numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import splu
dT, a, Gam, K, dx, T, every = [float(v) for v in sys.argv[1:8]]; Gam /= 1000
g, cp, Rd, p0 = 9.81, 1004.0, 287.0, 1e5
R, H, G = 2000.0, 4000.0, 3; nr, nz = round(R / dx), round(H / dx)
rF, zF = np.arange(nr + 1) * dx, np.arange(nz + 1) * dx; rC, zC = rF[:-1] + dx / 2, zF[:-1] + dx / 2
th0 = lambda z: 300 + Gam * z
exner = lambda z: 1 - g / cp * (z / 300 if Gam == 0 else np.log(th0(z) / 300) / Gam)
rho = lambda z: p0 * exner(z) ** (cp / Rd - 1) / (Rd * th0(z))
dC, dF = rho(zC)[:, None], rho(zF)[:, None]; z0 = 1.5 * a
L = np.hypot(rC[None], zC[:, None] - z0) / a; th = np.where(L <= 1, dT * np.cos(np.pi * L / 2) ** 2, 0.0)

def ext(q, ax, s, face=False):      # 유령 셀. s: 반사 부호. face: 벽에 놓인 변수
    q = np.moveaxis(q, ax, 0); lo, hi = (q[G:0:-1], q[-2:-G-2:-1]) if face else (q[G-1::-1], q[:-G-1:-1])
    return np.moveaxis(np.concatenate([s * lo, q, s * hi]), 0, ax)
def d5(q, c, ax):                   # 5차 풍상 ∂q/∂x
    q = np.moveaxis(q, ax, 0); n = q.shape[0]; s = lambda k: q[G+k:n-G+k]
    up = (-2*s(-3) + 15*s(-2) - 60*s(-1) + 20*s(0) + 30*s(1) - 3*s(2)) / 60
    dn = (2*s(3) - 15*s(2) + 60*s(1) - 20*s(0) - 30*s(-1) + 3*s(-2)) / 60
    return np.where(c >= 0, np.moveaxis(up, 0, ax), np.moveaxis(dn, 0, ax)) / dx
def rhs(u, w, th):                  # u (nz, nr+1), w (nz+1, nr), th (nz, nr)
    ur, uz, wr, wz, tr, tz = ext(u, 1, -1, True), ext(u, 0, 1), ext(w, 1, 1), ext(w, 0, -1, True), ext(th, 1, 1), ext(th, 0, 1); i = slice(1, -1); m = slice(G-1, -(G-1))
    wu = np.zeros_like(u); wu[:, i] = 0.25 * (w[:-1, :-1] + w[:-1, 1:] + w[1:, :-1] + w[1:, 1:])
    fu = -u * d5(ur, u, 1) - wu * d5(uz, wu, 0)
    fu[:, i] += K * (np.diff(rC * np.diff(u, axis=1) / dx, axis=1) / dx / rF[i] - u[:, i] / rF[i] ** 2)
    fu += K * np.diff(dF * np.diff(uz[m], axis=0) / dx, axis=0) / dx / dC
    uc, wc = 0.5 * (u[:, 1:] + u[:, :-1]), 0.5 * (w[1:] + w[:-1])
    uw = np.zeros_like(w); uw[i] = 0.5 * (uc[:-1] + uc[1:])
    fw = -uw * d5(wr, uw, 1) - w * d5(wz, w, 0); fw[i] += g * 0.5 * (th[1:] + th[:-1]) / th0(zF[i])[:, None]
    fw += K * np.diff(rF * np.diff(wr[:, m], axis=1) / dx, axis=1) / dx / rC
    fw[i] += K * np.diff(dC * np.diff(w, axis=0) / dx, axis=0) / dx / dF[i]
    ft = -uc * d5(tr, uc, 1) - wc * d5(tz, wc, 0) - wc * Gam
    ft += K * np.diff(rF * np.diff(tr[:, m], axis=1) / dx, axis=1) / dx / rC + K * np.diff(dF * np.diff(tz[m], axis=0) / dx, axis=0) / dx / dC
    fu[:, 0] = fu[:, -1] = 0; fw[0] = fw[-1] = 0
    return fu, fw, ft
def lap(wt, vol):                   # 면 가중값 wt (벽 0), 셀 가중값 vol
    q = wt.copy(); q[0] = q[-1] = 0; return sp.diags([q[1:-1] / vol[1:], -(q[:-1] + q[1:]) / vol, q[1:-1] / vol[:-1]], [-1, 0, 1]) / dx ** 2
# ∇·(ρ̄∇φ) = ∇·(ρ̄u)/Δt
A = (sp.kron(sp.diags(dC[:, 0]), lap(rF, rC)) + sp.kron(lap(dF[:, 0], np.ones(nz)), sp.eye(nr))).tolil(); A[0, :] = 0; A[0, 0] = 1; LU = splu(A.tocsc())
def project(u, w):
    b = (dC * np.diff(rF * u, axis=1) / rC / dx + np.diff(dF * w, axis=0) / dx).ravel(); b[0] = 0; p = LU.solve(b).reshape(nz, nr)
    u[:, 1:-1] -= np.diff(p, axis=1) / dx; w[1:-1] -= np.diff(p, axis=0) / dx
def interp(q, r, z, r0, z0_):       # 쌍일차
    x, y = np.clip((r - r0) / dx, 0, q.shape[1] - 1.001), np.clip((z - z0_) / dx, 0, q.shape[0] - 1.001); i, k = x.astype(int), y.astype(int); x -= i; y -= k
    return (1-y)*((1-x)*q[k, i] + x*q[k, i+1]) + y*((1-x)*q[k+1, i] + x*q[k+1, i+1])
vel = lambda u, w, r, z: (interp(u, r, z, 0, dx / 2), interp(w, r, z, dx / 2, 0))
d = a / 20; pr, pz = [q.ravel() for q in np.meshgrid(np.arange(d / 2, a, d), np.arange(z0 - a + d / 2, z0 + a, d))]; ok = np.hypot(pr, pz - z0) < a; pr, pz = pr[ok], pz[ok]; pm = pr * rho(pz)
zc = lambda: float((pm * pz).sum() / pm.sum())
u, w, t, out, zs, nxt = np.zeros((nz, nr + 1)), np.zeros((nz + 1, nr)), 0.0, [], zc(), every
while t < T - 1e-9:
    c = max(np.abs(u).max() + np.abs(w).max(), 0.5) / dx; dt = min(1.0, 0.8 / c, 0.2 * dx * dx / K, nxt - t); s0 = (u, w, th); s = s0
    for f in (1/3, 1/2, 1):
        F = rhs(*s); s = tuple(q + f * dt * h for q, h in zip(s0, F)); project(s[0], s[1])
    um, wm = 0.5 * (u + s[0]), 0.5 * (w + s[1]); u, w, th = s
    a1, b1 = vel(um, wm, pr, pz); a2, b2 = vel(um, wm, np.abs(pr + dt / 2 * a1), pz + dt / 2 * b1); pr, pz = np.abs(pr + dt * a2), np.clip(pz + dt * b2, 0, H); t += dt
    if t >= nxt - 1e-9: out.append(dict(t=round(t, 6), wmax=float(w.max()), rise=zc() - zs, thmax=float(th.max()))); nxt += every
print(json.dumps(out))
