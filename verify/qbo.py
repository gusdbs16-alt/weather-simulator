"""준2년 진동 Q2의 기준값: 파 하나의 정상해 (명세 docs/specs/18-qbo.md).

ν dū/dz = F(z) − F_top, dI/dz = g(ū) = Nα/(k(c − ū)²), F = A e^{−I}, ū(0) = 0, I(0) = 0.
F_top을 구간 [0, A]에서 브렌트 법으로 사격한다. JS 모델과 독립된 코드다.
사용: python verify/qbo.py '<JSON {A, c, zc: [...]}>'  → JSON {u: [...], Ftop, check}
"""
import json
import sys

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

DAY = 86400.0
N, ALPHA, KW, NU = 0.02, 1 / (10 * DAY), 2 * np.pi / 4e7, 0.3
ZTOP = 18e3


def shoot(A, c, Ftop, zc=None):
    def rhs(z, y):
        u, I = y
        return [(A * np.exp(-I) - Ftop) / NU, N * ALPHA / (KW * (c - u) ** 2)]

    def hit(z, y):  # ū가 c에 닿으면 멈춤 (F_top이 너무 작음)
        return c - y[0] - 1e-9
    hit.terminal = True
    sol = solve_ivp(rhs, [0, ZTOP], [0.0, 0.0], method='DOP853', rtol=1e-10, atol=[1e-12 * c, 1e-12], events=hit, dense_output=True, t_eval=zc)
    return sol


def miss(A, c, Ftop):
    sol = shoot(A, c, Ftop)
    if sol.status == 1:  # 발산: 끝의 F를 0으로 보아 F_top이 너무 큰 쪽과 구분
        return -Ftop
    return A * np.exp(-sol.y[1, -1]) - Ftop


def main():
    o = json.loads(sys.argv[1])
    A, c, zc = o['A'], o['c'], np.array(o['zc'])
    Ftop = brentq(lambda F: miss(A, c, F), 0.0, A, xtol=1e-14 * A, rtol=1e-14)
    sol = shoot(A, c, Ftop, zc)
    u = sol.y[0]
    # 첫째 적분 확인: 1/(1 − ū/c) = 1 + μ(1 − f + f_T ln f), μ = AD/(νc), f = F/A
    D = KW * c * c / (N * ALPHA)
    mu, f, fT = A * D / (NU * c), np.exp(-sol.y[1]), Ftop / A
    chk = np.max(np.abs(1 / (1 - u / c) - (1 + mu * (1 - f + fT * np.log(f)))))
    print(json.dumps({'u': u.tolist(), 'Ftop': Ftop, 'mu': mu, 'check': chk}))


if __name__ == '__main__':
    main()
