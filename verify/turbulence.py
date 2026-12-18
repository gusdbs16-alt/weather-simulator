"""난류(명세 08)의 독립 코드: 배정밀도 유사 스펙트럼법, 실수 FFT (scipy.fft.rfftn).
웹 솔버(WebGPU 단정밀도, 회전형 u×ω, 복소 FFT에 두 실수장을 묶어 변환)와 달리 비선형항을 발산형 −∂ⱼ(uᵢuⱼ)로 계산한다.
시간 적분은 점성 적분인자 RK4, 같은 Δt = 0.02. 절단은 |k| ≤ N/3 (64³: 21, 128³: 42).
사용: python verify/turbulence.py <N> <Re> [끝 시각 15] → JSON {E: [...], Z: [...]} (매 단계, t = 0부터)
FFT_WORKERS 환경변수로 FFT 스레드 수를 정한다.
"""
import sys, os, json
import numpy as np, scipy.fft as F
N, Re = int(sys.argv[1]), float(sys.argv[2]); T = float(sys.argv[3]) if len(sys.argv) > 3 else 15.0
dt, nu, K, W = 0.02, 1 / Re, N // 3, int(os.environ.get('FFT_WORKERS', '1'))
x = 2 * np.pi * np.arange(N) / N; X, Y, Z = np.meshgrid(x, x, x, indexing='ij')  # 배열 [i, j, k] ↔ (x, y, z)
u = np.stack([np.sin(X) * np.cos(Y) * np.cos(Z), -np.cos(X) * np.sin(Y) * np.cos(Z), np.zeros_like(X)])
k1, kr = np.fft.fftfreq(N, 1 / N), np.fft.rfftfreq(N, 1 / N)
kv = np.stack(np.meshgrid(k1, k1, kr, indexing='ij')); k2 = (kv ** 2).sum(0)
keep = (k2 > 0) & (k2 <= K * K); k2s = np.where(k2 == 0, 1, k2)
wt = np.where((kv[2] == 0) | (kv[2] == N / 2), 1.0, 2.0)  # 실수 FFT는 kz ≥ 0 절반만 저장한다
fwd = lambda f: F.rfftn(f, axes=(-3, -2, -1), workers=W) / N ** 3
inv = lambda g: F.irfftn(g, s=(N, N, N), axes=(-3, -2, -1), workers=W) * N ** 3
proj = lambda g: (g - kv * ((kv * g).sum(0) / k2s)) * keep

def nl(uh):
    q = inv(uh); out = np.zeros_like(uh)
    for i in range(3):
        for j in range(i, 3):
            p = fwd(q[i] * q[j]); out[i] -= 1j * kv[j] * p
            if j != i: out[j] -= 1j * kv[i] * p
    return proj(out)

def diag(uh):
    a = (np.abs(uh) ** 2).sum(0); return 0.5 * (wt * a).sum(), 0.5 * (wt * k2 * a).sum()

uh = proj(fwd(u)); E1, Eh = np.exp(-nu * k2 * dt), np.exp(-0.5 * nu * k2 * dt); out = [diag(uh)]
for n in range(round(T / dt)):
    a = nl(uh); b = nl(Eh * (uh + 0.5 * dt * a)); c = nl(Eh * uh + 0.5 * dt * b); d = nl(E1 * uh + dt * Eh * c)
    uh = E1 * uh + dt / 6 * (E1 * a + 2 * Eh * (b + c) + d); out.append(diag(uh))
    if not np.isfinite(out[-1][0]): sys.exit('발산')
print(json.dumps({'N': N, 'Re': Re, 'E': [o[0] for o in out], 'Z': [o[1] for o in out]}))
