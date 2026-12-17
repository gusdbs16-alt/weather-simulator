// 엘니뇨·라니냐 검증 표. 기준은 docs/specs/09-enso.md (확정본)
import * as E from '../tests/enso.mjs';
import { P } from '../web/sims/enso/physics.js';
import { row, pct, python } from './util.mjs';
export const title = '엘니뇨·라니냐';
export const note = '\n독립 계산(`verify/enso.py`)은 해가 exp(λt)에 비례한다고 두고 특성선 위의 구적과 복소 뉴턴법으로 λ를 구한다. 시간 적분과 격자를 쓰지 않는다. T_E는 동태평양(동서 영역의 60~90 %)의 평균 수온 편차다.\n';
export default async () => {
  const q = JSON.parse(await python(['verify/enso.py', '0.018', '0.022', '0.024'])), rows = [], far = (a, b) => Math.abs(a / b - 1);
  for (const [n, m, at, d, ref] of [['적도 켈빈파의 동진 속도', 0, 0.2, 40, P.c], ['첫째 적도 로스비파의 서진 속도', 1, 0.8, 80, -P.c / 3]]) { const v = E.speed(m, at, d); rows.push(row(n, `${Math.abs(ref).toFixed(3)} m/s`, `${Math.abs(v).toFixed(3)} m/s (${pct(v, ref)})`, '±1 %', far(v, ref) <= 0.01)); }
  rows.push(row('장파 근사의 위상속도 오차 (주기 4년, n = 1~9)', '0', `${(q.longwave * 100).toFixed(3)} %`, '1 % 이하', q.longwave <= 0.01));
  for (const [n, k] of [['동쪽 벽에서 켈빈파 → 로스비파', 'east'], ['서쪽 벽에서 로스비파 → 켈빈파', 'west']]) { const v = E.reflect(k); rows.push(row(`반사 계수: ${n}`, '0.707', `${v.toFixed(3)} (${pct(v, Math.SQRT1_2)})`, '±1 %', far(v, Math.SQRT1_2) <= 0.01)); }
  const st = E.steady(), top = Math.max(...q.steady.map(Math.abs)), d = Math.max(...st.h.map((v, i) => Math.abs(v - q.steady[i]))) / top;
  rows.push(row('일정한 바람의 정상 응답 (독립 계산)', `서쪽 끝 ${q.steady[0].toFixed(2)} m, 동쪽 끝 ${q.steady.at(-1).toFixed(2)} m`, `${st.h[0].toFixed(2)} m, ${st.h.at(-1).toFixed(2)} m (최대 차이 ${(d * 100).toFixed(2)} %)`, '1 % 이하', d <= 0.01));
  rows.push(row('정상 상태의 힘의 균형 g′∂h/∂x = τ/(ρ₀H)', '1', q.balance.toFixed(3), '±5 %', Math.abs(q.balance - 1) <= 0.05));
  for (const mu of ['0.018', '0.022', '0.024']) { const [g, T] = q.modes[mu], r = E.linear(+mu); rows.push(row(`결합 모드 μ = ${mu}: 주기와 성장률 (독립 고유값)`, `${T.toFixed(2)}년, ${g.toFixed(3)}/년`, `${r.period.toFixed(2)}년 (${pct(r.period, T)}), ${r.growth.toFixed(3)}/년, 깊이 편차 ${r.hm.toExponential(1)} m 이하`, '주기 ±2 %, 성장률 ±0.03/년, 깊이 편차 0.4 m 이하', far(r.period, T) <= 0.02 && Math.abs(r.growth - g) <= 0.03 && r.growth * g > 0 && r.hm <= 0.4)); }
  const a = E.cycle(); for (const [n, o] of [['시간 간격 1/2', { dt: 3 * 3600 }], ['격자 간격 1/2', { nx: 300, dt: 3 * 3600 }]]) { const b = E.cycle(o); rows.push(row(`유한 진폭 진동: ${n}과 비교`, `진폭 ${b.amp.toFixed(3)} K, 주기 ${b.period.toFixed(3)}년`, `${a.amp.toFixed(3)} K (${pct(a.amp, b.amp)}), ${a.period.toFixed(3)}년 (${pct(a.period, b.period)})`, '±2 %', far(a.amp, b.amp) <= 0.02 && far(a.period, b.period) <= 0.02)); }
  const m = E.mirror(); rows.push(row('초기 바람의 부호를 바꾸면 편차의 부호만 바뀜', '0', m.toExponential(1), '10⁻¹⁰ 이하', m <= 1e-10));
  return rows;
};
