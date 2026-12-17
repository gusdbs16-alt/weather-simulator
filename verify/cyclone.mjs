// 온대저기압 검증 표. 기준은 docs/specs/03-cyclone.md 6절
import * as Q from '../tests/cyclone.mjs';
export const title = '온대저기압';
export const note = '\n기준값은 문헌의 수치가 아니라 두 층 준지균 방정식의 선형 해석해와, JS와 따로 쓴 Python 계산(verify/waves.py: 행렬 고유값, 전체 장의 변화율)이다.\n';
export default ({ row, waves }) => {
  const D = 86400, e = x => x.toExponential(1), pc = (a, b) => `${((a / b - 1) * 100).toFixed(2)} %`, cs = Q.shearCases(), x = Q.exchange(), jc = Q.jetCase(), py = waves({ shear: cs, jet: jc, qg_tend: x.q }), got = cs.map((c, i) => Q.shear(c, py.shear[i])), rows = [];
  const grow = (i, name) => rows.push(row(name, `${(py.shear[i].sigma * D).toFixed(3)} /일`, `${(got[i].sigma * D).toFixed(3)} /일 (${pc(got[i].sigma, py.shear[i].sigma)})`, '±1 %', Math.abs(got[i].sigma / py.shear[i].sigma - 1) <= 0.01)), km = i => `${(cs[i].L / 1000).toLocaleString('en')} km`;
  for (let i = 0; i < 4; i++) { const c = cs[i], k2 = c.k ** 2, kd = 2 * c.F, th = c.k * 15 * Math.sqrt((kd - k2) / (kd + k2)); if (Math.abs(th / py.shear[i].sigma - 1) > 1e-6) throw new Error('Python 고유값과 손으로 푼 식이 다르다'); grow(i, `성장률, 파장 ${km(i)} (β = 0, 마찰 없음)`); }
  for (let i = 4; i < 9; i++) { grow(i, `성장률, 파장 ${km(i)} (45°, 마찰 5일)`); rows.push(row(`위상 속도, 파장 ${km(i)} (45°, 마찰 5일)`, `${py.shear[i].c.toFixed(2)} m/s`, `${got[i].c.toFixed(2)} m/s (${pc(got[i].c, py.shear[i].c)})`, '±1 %', Math.abs(got[i].c / py.shear[i].c - 1) <= 0.01)); }
  rows.push(row('단파 차단: 마찰이 없는 경우 파장 2,000 km 섭동의 5일 후 진폭비', '1배', `${got[9].ratio.toFixed(4)}배`, '±1 %', Math.abs(got[9].ratio - 1) <= 0.01));
  const j = Q.jet(jc, py.jet), c = Q.conserve(), o = Q.order(), w = Q.omega(), l = Q.life(), r = Q.resolution(), t = Math.max(...[0, 1].map(i => Q.l2(x.t[i], py.qg_tend[i])));
  rows.push(row('기본 제트의 성장률, 파장 4,000 km (Python 고유값)', `${(py.jet.sigma * D).toFixed(3)} /일`, `${(j.sigma * D).toFixed(3)} /일 (${pc(j.sigma, py.jet.sigma)})`, '±1 %', Math.abs(j.sigma / py.jet.sigma - 1) <= 0.01),
    row('기본 제트의 위상 속도, 파장 4,000 km (Python 고유값)', `${py.jet.c.toFixed(2)} m/s`, `${j.c.toFixed(2)} m/s (${pc(j.c, py.jet.c)})`, '±1 %', Math.abs(j.c / py.jet.c - 1) <= 0.01),
    row('상하층 기압골의 위상차 (상층이 서쪽)', `${py.jet.tilt.toFixed(1)}°`, `${j.tilt.toFixed(1)}°`, '±2°', Math.abs(j.tilt - py.jet.tilt) <= 2),
    row('에너지 보존 (기본류와 마찰이 없는 경우), 5일', '0', e(c[0]), '10⁻⁴ 이하', c[0] <= 1e-4), row('상층, 하층의 위치 엔스트로피 보존, 적분 5일', '0', `${e(c[1])}, ${e(c[2])}`, '10⁻³ 이하', Math.max(c[1], c[2]) <= 1e-3),
    row('오메가 방정식과 열역학 방정식의 연직 속도 비교, 적분 6일', '0', `상대 L2 ${(w * 100).toFixed(2)} %`, '1 % 이하', w <= 0.01), row('섭동 에너지 수지의 잔차, 적분 8일', '0', `최대 에너지의 ${(l.res * 100).toFixed(3)} %`, '1 % 이하', l.res <= 0.01),
    row('시간 적분의 수렴 차수', '4', o.order.toFixed(2), '3.5 이상', o.order >= 3.5),
    row('하층 지위고도의 격자 의존성 (128²와 256²), 적분 6일', '0', `상대 L2 ${(r.err * 100).toFixed(2)} %, 최저값 차 ${(r.min * 100).toFixed(2)} %`, '각각 5 % 이하', r.err <= 0.05 && Math.abs(r.min) <= 0.05),
    row('발달기(적분 4일): 북향 열수송, 기압골의 서쪽 기울기, 경압 변환', '모두 양수', `${l.sign.vt.toFixed(1)} K m/s, ${l.sign.tilt.toFixed(0)}°, ${(l.sign.bc * D).toFixed(0)} m²/s²/일`, '부호', l.sign.vt > 0 && l.sign.tilt > 0 && l.sign.bc > 0),
    row('성장한 흐름의 준지균 위치와도 경향 (Python)', '0', `상대 L2 ${e(t)}`, '10⁻⁶ 이하', t <= 1e-6));
  return rows;
};
