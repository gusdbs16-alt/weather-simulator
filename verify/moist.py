"""습윤 과정의 독립 계산 (명세 docs/specs/12-moist.md M3, M4, T3).

입력 JSON(tests/moist.mjs의 implCases)의 상태마다 같은 식을 따로 풀어 이 모델의 출력과의 차이를 낸다.
- 포화 조정: CM1 eqtset=2의 고정점(T = T₀ − t₁ (q_v − q_v0), q_v = q_s(p(T, q_v), T))을 이분법으로 푼다.
  이 모델은 같은 식을 뉴턴형 반복으로 푼다.
- Kessler: 과정률 A, C, E, 빗방울 낙하 속도, 한 스텝 뒤의 T (CM1 kessler.F의 식).
- 해면 플럭스: CM1 cecd=1의 z₀, u*, H, E.
사용: python verify/moist.py 입력.json  → 표준 출력에 JSON
"""
import json, math, sys

d = json.load(open(sys.argv[1]))
C = d['C']
Rd, Rv, cv, cp, p0 = C['Rd'], C['Rv'], C['cv'], C['cp'], C['p0']
cvv, cpl, lv1, lv2, eps, kap = C['cvv'], C['cpl'], C['lv1'], C['lv2'], C['eps'], C['kap']


def esat(T, p):
    return min(611.2 * math.exp(17.67 * (T - 273.15) / (T - 29.65)), 0.5 * p)


def qsat(p, T):
    e = esat(T, p)
    return eps * e / (p - e)


def satadj(rho, T0, qv0, qc0, ql):
    t1 = (lv1 - lv2 * T0 - Rv * T0) / (cv + cvv * qv0 + cpl * ql)
    p = rho * (Rd + Rv * qv0) * T0
    if not (qc0 > 1e-12 or qv0 > qsat(p, T0)):
        return T0, qv0, qc0
    # 모두 증발해도 불포화이면 q_c = 0
    Te = T0 - t1 * qc0
    if rho * (Rd + Rv * (qv0 + qc0)) * Te > 0 and qv0 + qc0 <= qsat(rho * (Rd + Rv * (qv0 + qc0)) * Te, Te):
        return Te, qv0 + qc0, 0.0
    # g(q) = q − q_s(p(q), T(q)) = 0, q ∈ [작은 값, q_v0 + q_c0]
    def g(q):
        T = T0 - t1 * (q - qv0)
        return q - qsat(rho * (Rd + Rv * q) * T, T)
    a, b = 1e-12, qv0 + qc0
    ga = g(a)
    for _ in range(200):
        m = 0.5 * (a + b)
        gm = g(m)
        if (gm > 0) == (ga > 0):
            a, ga = m, gm
        else:
            b = m
    q = 0.5 * (a + b)
    return T0 - t1 * (q - qv0), q, qv0 + qc0 - q


def kessler(c):
    rho, p, T, qv, qc, qr, dt = (c[k] for k in ('rho', 'p', 'T', 'qv', 'qc', 'qr', 'dt'))
    A = max(1e-3 * (qc - 1e-3), 0.0) if qc > 0 else 0.0
    Cr = 2.2 * qc * qr ** 0.875 if (qc > 0 and qr > 0) else 0.0
    E, qs = 0.0, 0.0
    if qr > 0:
        qs = qsat(p, T)
        if qv < qs:
            rq = rho * qr
            E = (1.6 + 30.3922 * rq ** 0.2046) * (1 - qv / qs) * rq ** 0.525 / ((2.03e4 + 9.584e6 / (qs * p)) * rho)
    v = 14.34 * (rho * qr) ** 0.1346 * math.sqrt(1.15 / rho) if qr > 1e-12 else 0.0
    ar, cr, er = A * dt, Cr * dt, E * dt
    if er > 0:
        er = min(er, qr)
        if qv + er > qs:
            er = qs - qv
    if ar + cr > qc:
        s = ar + cr
        ar, cr = qc * ar / s, qc * cr / s
    qv2, qc2, qr2 = qv + er, qc - ar - cr, qr + ar + cr - er
    T2 = T - er * (lv1 - lv2 * T - Rv * T) / (cv + cvv * qv2 + cpl * (qc2 + qr2)) if er > 0 else T
    return {'A': A, 'C': Cr, 'E': E, 'v': v, 'T': T2}


def sfc(c):
    cd, ck, sst = c['c']['cd'], c['c']['ck'], c['c']['sst']
    z0 = 10 / (math.exp(kap / math.sqrt(cd)) - 1)
    L = math.log((c['za'] + z0) / z0)
    ust = kap * c['s1'] / L
    s10 = c['s1'] * math.log((10 + z0) / z0) / L
    pis = (c['ps'] / p0) ** (Rd / cp)
    return {'ust': ust, 'H': ck * s10 * (sst / pis - c['th1']), 'E': ck * s10 * (qsat(c['ps'], sst) - c['qv1'])}


def mixed(a, b, r, ab):
    """상대 r 또는 절대 ab 안이면 0, 아니면 상대 차"""
    e = abs(a - b)
    return 0.0 if e <= ab or e <= r * abs(b) else e / max(abs(b), 1e-300)


out = {'sat': {}, 'kes': 0.0, 'kesMax': {}, 'sfc': 0.0}
for c in d['sat']:
    T, qv, qc = satadj(c['rho'], c['T'], c['qv'], c['qc'], c['qc'])
    s = out['sat'].setdefault(c['name'], [0.0, 0.0, 0])
    s[0] = max(s[0], abs(c['out']['T'] - T))
    s[1] = max(s[1], abs(c['out']['qc'] - qc))
    s[2] += qc == 0.0  # 독립 계산에서 구름물이 모두 증발한 경우의 수
for c in d['kes']:
    k = kessler(c)
    got = {'A': c['r']['A'], 'C': c['r']['C'], 'E': c['r']['E'], 'v': c['v'], 'T': c['out']['T']}
    for n in k:
        e = mixed(got[n], k[n], 1e-10, 1e-18)
        out['kesMax'][n] = max(out['kesMax'].get(n, 0.0), abs(got[n] - k[n]) / max(abs(k[n]), 1e-300) if k[n] else abs(got[n]))
        out['kes'] = max(out['kes'], e)
for c in d['sfc']:
    k = sfc(c)
    for n in k:
        out['sfc'] = max(out['sfc'], abs(c['out'][n] - k[n]) / max(abs(k[n]), 1e-300))
print(json.dumps(out))
