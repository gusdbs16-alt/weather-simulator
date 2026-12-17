// 로스비파 검증 표. 기준은 docs/specs/02-rossby-wave.md 6절
import * as R from '../tests/rossby.mjs';
export const title = '로스비파';
export const note = '\n기준값은 문헌의 수치가 아니라 비발산 순압 와도방정식의 정확해와, JS와 따로 쓴 Python 계산(verify/waves.py)이다.\n';
export default ({ row, waves }) => {
  const e = x => x.toExponential(1), dg = x => `${x.toFixed(3)}°/일`, d = R.free(), m = R.mixed(), st = R.free({ U: 2 * R.OMEGA * R.A / 28 }), z = R.free({ spin: 0 }), x = R.exchange(), py = waves({ sphere: x.q }).sphere, t = R.l2(x.tend, py.tend), lin = R.l2(x.psi, py.lin_psi), c = R.conserve(), o = R.order(), h = R.resolution(), ex = R.free({ m: 8, l: 4, amp: 30 }, 20);
  return [
    row('기본 실험의 위상 속도 (해석해)', dg(d.cth), dg(d.c), '±0.01°/일', Math.abs(d.c - d.cth) <= 0.01),
    row('기본 실험의 와도장, 적분 10일', '0', `상대 L2 ${e(d.err)}`, '10⁻³ 이하', d.err <= 1e-3),
    row(`파수 1, 3, 5가 중첩된 대진폭 파동(최대 ${m.wind.toFixed(0)} m/s), 5일`, '0', `상대 L2 ${e(m.err)}`, '10⁻³ 이하', m.err <= 1e-3),
    row('적도 서풍 33.2 m/s에서 파동의 정체', '0°', `10일 동안 ${e(Math.abs(st.moved))}°`, '0.05° 이하', Math.abs(st.moved) <= 0.05),
    row('자전이 없는 경우의 위상 속도 (해석해)', dg(z.cth), dg(z.c), '±0.01°/일', Math.abs(z.c - z.cth) <= 0.01),
    row('다중 파동과 산악 강제가 있는 흐름의 와도 경향 (Python)', '0', `상대 L2 ${e(t)}`, '10⁻⁶ 이하', t <= 1e-6),
    row('에너지 보존, 적분 5일', '0', e(c.energy), '10⁻⁴ 이하', c.energy <= 1e-4), row('엔스트로피 보존, 적분 5일', '0', e(c.enstrophy), '10⁻³ 이하', c.enstrophy <= 1e-3), row('각운동량 보존, 적분 5일', '0', e(c.am), '10⁻¹⁰ 이하', c.am <= 1e-10),
    row('낮은 산에 의한 정상파, 적분 60일 (Python 선형해)', '0', `상대 L2 ${(lin * 100).toFixed(2)} %`, '2 % 이하', lin <= 0.02),
    row('시간 적분의 수렴 차수', '4', o.order.toFixed(2), '3.5 이상', o.order >= 3.5),
    row('높이 2,000 m 산, 적분 15일: 해상도 T42와 T85의 차이', '0', `상대 L2 ${(h * 100).toFixed(2)} %`, '5 % 이하', h <= 0.05),
    row('실험 변수의 극단값(파수 8, 마디 4, 30 m/s), 20일', '0', `상대 L2 ${e(ex.err)}`, '10⁻² 이하', ex.err <= 1e-2),
  ];
};
