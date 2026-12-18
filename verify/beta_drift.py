"""베타 표류의 독립 코드 (명세 15 B3). NumPy로 한 층 비발산 순압 와도 방정식을 푼다.
qg.js(두 층, 플럭스형 비선형 항)와 따로 구현했다: 비선형 항은 이류형 u·∇ζ, 순압 한 층.
같은 것: 영역, 격자, 시간 간격, 2/3 마스크, RK4와 초점성 적분 인자, 처음 소용돌이(ψ 표, 누적 사다리꼴 Δr = 10 m),
중심 추적 규칙(와도 최대점에서 2r_m 안, 무게 max(ζ − ζ_max/2, 0)의 무게중심).
사용: python verify/beta_drift.py <Vm> <b> <lat> [hours]  → 표준 출력에 JSON {rows: [{t, dx, dy}], field: 마지막 와도장(float64 base64)}
"""
import base64, json, sys
import numpy as np

OMEGA, A, L, RM, N = 7.292e-5, 6.371e6, 6.144e6, 100e3, 256
Vm, b, lat = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3])
hours = int(sys.argv[4]) if len(sys.argv) > 4 else 72
beta = 2 * OMEGA * np.cos(np.radians(lat)) / A
dt = 180.0
m = np.fft.fftfreq(N, 1.0 / N)                      # 정수 파수
k = 2 * np.pi * m / L
KX, KY = np.meshgrid(k, k)                          # [j, i]: 행이 y
K2 = KX ** 2 + KY ** 2
cut = (N - 1) // 3
keep = (np.abs(m)[None, :] <= cut) & (np.abs(m)[:, None] <= cut)
kmax = np.hypot(2 * np.pi * cut / L, 2 * np.pi * cut / L)
nu = 1 / (3 * 3600) / kmax ** 8
E = np.exp(-nu * K2 ** 4 * dt / 2)
inv = np.where(K2 > 0, -1.0 / np.where(K2 > 0, K2, 1), 0.0)

d = L / N
dr = 10.0
rr = np.arange(int(np.ceil(0.75 * L / dr)) + 1) * dr
ss = rr / RM
Vr = Vm * ss * np.exp((1 - ss ** b) / b)
tab = np.concatenate([[0.0], np.cumsum(0.5 * (Vr[1:] + Vr[:-1]) * dr)])   # ψ(r) = ∫₀^r V dr′
off = round(L / 8 / d)
i0, j0 = N // 2 + off, N // 2 - off
I, J = np.meshgrid(np.arange(N), np.arange(N))
x = (I - i0) * d; y = (J - j0) * d
x -= L * np.round(x / L); y -= L * np.round(y / L)
psi = np.interp(np.hypot(x, y), rr, tab)
Z = -K2 * np.fft.fft2(psi) * keep                                       # ζ = ∇²ψ

def tend(Z):
    P = inv * Z
    u = np.real(np.fft.ifft2(-1j * KY * P)); v = np.real(np.fft.ifft2(1j * KX * P))
    zx = np.real(np.fft.ifft2(1j * KX * Z)); zy = np.real(np.fft.ifft2(1j * KY * Z))
    return (-np.fft.fft2(u * zx + v * zy) - beta * np.fft.fft2(v)) * keep

def step(Z):
    k1 = tend(Z); y = E * (Z + 0.5 * dt * k1)
    k2 = tend(y); y = E * Z + 0.5 * dt * k2
    k3 = tend(y); y = E * (E * Z + dt * k3)
    k4 = tend(y)
    return E * E * Z + dt / 6 * (E * E * k1 + 2 * E * (k2 + k3) + k4)

R = int(np.ceil(2 * RM / d))
OI, OJ = np.meshgrid(np.arange(-R, R + 1), np.arange(-R, R + 1))
disk = (OI ** 2 + OJ ** 2) * d * d <= 4 * RM ** 2

def center(Z):
    q = np.real(np.fft.ifft2(Z)); j, i = np.unravel_index(np.argmax(q), q.shape)
    w = q[(j + OJ) % N, (i + OI) % N] - 0.5 * q[j, i]
    w = np.where(disk & (w > 0), w, 0.0)
    return ((i + (w * OI).sum() / w.sum()) * d) % L, ((j + (w * OJ).sum() / w.sum()) * d) % L

c0 = center(Z); rows = [{'t': 0.0, 'dx': 0.0, 'dy': 0.0}]
per = round(3600 / dt)
for h in range(1, hours + 1):
    for _ in range(per): Z = step(Z)
    cx, cy = center(Z); ddx = cx - c0[0]; ddy = cy - c0[1]
    ddx -= L * round(ddx / L); ddy -= L * round(ddy / L)
    rows.append({'t': h * 3600.0, 'dx': float(ddx), 'dy': float(ddy)})
q = np.ascontiguousarray(np.real(np.fft.ifft2(Z)), dtype='<f8')
print(json.dumps({'rows': rows, 'field': base64.b64encode(q.tobytes()).decode()}))
