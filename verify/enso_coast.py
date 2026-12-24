"""실제 해안선의 엘니뇨 해양: 명세 docs/specs/09b-enso-coast.md의 식을 따로 쓴 한 단계 (C15). 웹 솔버의 코드를 쓰지 않는다.

사용: python verify/enso_coast.py group → 첫째 로스비파의 가중 평균 군속도 / (c/3) (C2)
      python verify/enso_coast.py <입력 json>. 입력: 바다 칸 자료(basin.js의 값), 처음 u, v, h, T, 결합 세기와 초기 바람. 출력: 두 단계(순서 u→v, v→u) 뒤의 값
"""
import json, math, sys
import numpy as np

if sys.argv[1] == 'group':
    # 근사하지 않은 분산관계 ω³ − (k² + 3)ω − k = 0 (n = 1, 길이 R, 시간 R/c)의 가장 느린 근. 파속 e^{−(x/W)²}의 에너지 스펙트럼 e^{−k²W²/2}로 가중한다
    k = np.linspace(1e-4, 3, 6000); w = np.array([sorted(np.roots([1, 0, -(q * q + 3), -q]).real, key=abs)[0] for q in k]); cg = np.gradient(w, k)
    R = math.sqrt(2.5 / (2 * 7.292e-5 / 6.371e6)); E = np.exp(-(k * 1.5e6 / R) ** 2 / 2); print(json.dumps(abs(3 * (cg * E).sum() / E.sum()))); sys.exit()
q = json.load(open(sys.argv[1]))
A, OM, YR, DAY = 6.371e6, 7.292e-5, 365 * 86400, 86400
beta, H, c, rho, r = 2 * OM / A, 150.0, 2.5, 1025.0, 1 / (2.5 * 365 * 86400)
g, NX = c * c / H, 400
dx = 2 * math.pi * A / NX
L = 174 * dx
dy = np.array(q['dy']) * 1e3
ny = len(dy)
edge = np.concatenate([[0], np.cumsum(dy)]) - dy.sum() / 2      # 줄의 남쪽·북쪽 경계
yc, yn = (edge[1:] + edge[:-1]) / 2, edge[1:]
sea = np.zeros((ny, NX), bool)
for j, rr in enumerate(q['sea']):
    i, on = 0, False
    for n in rr:
        sea[j, i:i + n] = on
        i, on = i + n, not on
openU = sea & np.roll(sea, -1, 1)                               # 칸 (j, i)의 동쪽 면
openV = np.zeros((ny, NX), bool)
openV[:-1] = sea[:-1] & sea[1:]                                 # 북쪽 면
for k in q['cu']: openU[k // NX, k % NX] = False
for k in q['cv']: openV[k // NX, k % NX] = False
lon = (np.arange(NX) + 0.5) * 0.9
X, XF = (np.arange(NX) + 0.5 - 137) / 174, (np.arange(NX) + 1 - 137) / 174


def pacific():
    """동태평양 적도에서 열린 면으로 번진 칸. 서쪽 한계는 8.5°S 북쪽 123.3°E, 남쪽 147°E"""
    p = np.zeros_like(sea)
    j0, i0 = int(np.argmax(yc > 0)), int(np.argmin(abs(X - 0.8)))
    lat = np.degrees(yc / A)
    allow = (lon[None, :] > np.where(lat > -8.5, 137 * 0.9, 147)[:, None]) & (lon[None, :] < 292)
    p[j0, i0] = True
    while True:
        n = p.copy()
        n |= np.roll(p & openU, 1, 1) | (np.roll(p, -1, 1) & openU)
        n[1:] |= p[:-1] & openV[:-1]
        n[:-1] |= p[1:] & openV[:-1]
        n &= allow & sea
        if (n == p).all(): return p
        p = n


pac = pacific()
fric = lambda y: r + np.maximum(0, abs(y) - 4.45e6) / (yc[-1] - 4.45e6) / (5 * DAY)
# 동서 점성: 칸 모서리 (i + ½, j + ½)
dist = np.zeros((ny, NX))
for j in range(ny):
    for i in range(NX):
        k = 0
        while openU[j, (i - k) % NX] and k < 20: k += 1
        dist[j, i] = k * dx if k < 20 else 1e9
Ax = np.zeros((ny, NX))
for j in range(ny - 1):
    for i in range(NX):
        if openU[j, i] and openU[j + 1, i] and openV[j, i] and openV[j, (i + 1) % NX]:
            Ax[j, i] = beta * dx ** 3 * max(0, 1 - min(dist[j, i], dist[j + 1, i]) / 8e5)
AY, eps, hs = 50.0, 1 / (60 * DAY), 40.0
gam = eps * 0.15 * 0.5 * (1 + np.tanh((X - 0.5) / 0.1))[None, :] * np.exp(-(yc / 5e5) ** 2)[:, None]
eq = abs(yc) <= 2e5
gam = gam / (np.exp(-(yc[eq] / 5e5) ** 2) * dy[eq]).sum() * dy[eq].sum()
gam[~pac] = 0
ca, al = 30.0, 1 / (2 * DAY)
Ls, ea = math.sqrt(ca / (2 * beta)), al / math.sqrt(2 * beta * ca)


def wind(T, t):
    """τ_x (동쪽 면), τ_y (북쪽 면) [N/m²]"""
    m, d = 15, dx / Ls
    Tt = (T * sea * dy[:, None])[eq].sum(0) / dy[eq].sum()
    w = np.exp(-(np.arange(-m, m + 1) * dx / 5e5) ** 2)
    F = sum(wk * np.roll(Tt, k) for k, wk in zip(range(-m, m + 1), w / w.sum()))
    # 칸 안에서 일정한 가열에 대한 주기 해: 그린 함수를 칸마다 적분해 더한다
    def ring(k, east):
        o = np.zeros(NX)
        for n in range(NX):
            s = n * d
            a = (1 - math.exp(-k * d / 2)) / k if n == 0 else math.exp(-k * s) * 2 * math.sinh(k * d / 2) / k
            o += a * np.roll(F, n if east else -n) / (1 - math.exp(-k * NX * d))
        tail = math.exp(-k * NX * d) * (math.exp(k * d / 2) - 1) / k / (1 - math.exp(-k * NX * d))   # 한 바퀴 돌아 같은 칸의 나머지 반
        corr = (1 - math.exp(-k * d / 2)) / k * (1 / (1 - math.exp(-k * NX * d)) - 1)
        return o - corr * F + (tail + corr) * F
    q0, q2 = -ring(ea, True), -ring(3 * ea, False)
    Yc, Yn, mu = yc / Ls, yn / Ls, q['mu']
    a, b = (q0 + np.roll(q0, -1)) / 2, (q2 + np.roll(q2, -1)) / 2
    tx = mu * (0.5 * a[None] * np.exp(-Yc ** 2 / 4)[:, None] + 0.5 * b[None] * ((Yc ** 2 - 3) * np.exp(-Yc ** 2 / 4))[:, None])
    ty = 0.5 * mu * (F + 4 * ea * q2)[None] * (Yn * np.exp(-Yn ** 2 / 4))[:, None]
    if t < 60 * DAY - 1:
        tx = tx + q['tb'] * np.exp(-((XF - 0.5) / 0.15) ** 2)[None] * np.exp(-(yc / 9e5) ** 2)[:, None] * (pac & np.roll(pac, -1, 1))
    return tx, ty


f, dn = beta * yn, np.append((dy[1:] + dy[:-1]) / 2, dy[-1])
u, v, h, T = (np.array(q[k], float).reshape(ny, NX) for k in 'uvhT')
dt = 7200.0
for k in range(2):
    tx, ty = wind(T, k * dt)
    u0, v0 = u.copy(), v.copy()

    def newu(u, v):
        n = u.copy()
        for j in range(ny):
            for i in range(NX):
                if not openU[j, i]: continue
                e = (i + 1) % NX
                cor = f[j] * (v[j, i] + v[j, e]) / 4 + (f[j - 1] * (v[j - 1, i] + v[j - 1, e]) / 4 if j else 0)
                fl = 0
                if j < ny - 1 and openU[j + 1, i] and openV[j, i] and openV[j, e]: fl += AY * (u0[j + 1, i] - u0[j, i]) / dn[j]
                if j and openU[j - 1, i] and openV[j - 1, i] and openV[j - 1, e]: fl -= AY * (u0[j, i] - u0[j - 1, i]) / dn[j - 1]
                n[j, i] = u[j, i] + dt * (cor - g * (h[j, e] - h[j, i]) / dx + tx[j, i] / rho / H - fric(yc[j]) * u0[j, i] + fl / dy[j])
        return n

    def newv(u, v):
        n = v.copy()
        for j in range(ny - 1):
            for i in range(NX):
                if not openV[j, i]: continue
                w, e = (i - 1) % NX, (i + 1) % NX
                cor = -f[j] / dn[j] * (dy[j] * (u[j, w] + u[j, i]) + dy[j + 1] * (u[j + 1, w] + u[j + 1, i])) / 4
                vis = (Ax[j, i] * (v0[j, e] - v0[j, i]) - Ax[j, w] * (v0[j, i] - v0[j, w])) / dx ** 2
                vis += AY * ((v0[j + 1, i] - v0[j, i]) / dy[j + 1] - (v0[j, i] - (v0[j - 1, i] if j else 0)) / dy[j]) / dn[j]
                n[j, i] = v[j, i] + dt * (cor - g * (h[j + 1, i] - h[j, i]) / dn[j] + ty[j, i] / rho / H - fric(yn[j]) * v0[j, i] + vis)
        return n
    if k == 0: u = newu(u, v); v = newv(u, v)
    else: v = newv(u, v); u = newu(u, v)
    div = (u - np.roll(u, 1, 1)) / dx + (v - np.vstack([np.zeros(NX), v[:-1]])) / dy[:, None]
    h = np.where(sea, h - dt * (H * div + fric(yc)[:, None] * h), 0)
    T = np.where(sea, T + dt * (-eps * T + gam * hs * np.tanh(h / hs)), 0)
print(json.dumps({**{k: w.ravel().tolist() for k, w in zip('uvhT', (u, v, h, T))}, 'pac': int(pac.sum())}))
