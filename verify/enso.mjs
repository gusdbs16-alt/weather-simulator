// 엘니뇨·라니냐 검증 표. 기준은 docs/specs/09-enso.md (2026-12-22 개정 초안 3). E는 통계 대기, G는 Gill 대기
import * as E from '../tests/enso.mjs';
import { P } from '../web/sims/enso/physics.js';
import { row, pct, python } from './util.mjs';
export const title = '엘니뇨·라니냐';
export const note = '\n독립 계산(`verify/enso.py`)은 해가 exp(λt)에 비례한다고 두고 특성선 위의 정확한 지수 적분과 복소 뉴턴법으로 λ를 구한다. 시간 적분과 웹 솔버의 격자를 쓰지 않는다. Gill 대기에서는 해수면 온도의 동서 분포 전체를 미지수로 두는 비선형 고유값 문제를 풀고, 대기의 응답은 주기 그린 함수를 칸마다 해석적으로 적분해 더한다. T_E는 동태평양(동서 영역의 60~90 %)의 평균 수온 편차, s는 기준 결합 세기(통계 대기 μ_S, Gill 대기 μ_G)에 대한 비다.\n';
const S = ['0.8', '1', '1.1'];
export default async () => {
  const far = (a, b) => Math.abs(a / b - 1), rows = [], mu = (atm, s) => +s * (atm === 'gill' ? P.muG : P.muS);
  const [q, ms, mg, m45, gq] = await Promise.all([python(['verify/enso.py', 'check']), python(['verify/enso.py', 'modes', 'stat', ...S.map(s => `${mu('stat', s)}`)]), python(['verify/enso.py', 'modes', 'gill', ...S.map(s => `${mu('gill', s)}`)]), python(['verify/enso.py', 'modes', 'gill', 'N=45', `${P.muG}`]), python(['verify/enso.py', 'gill'])].map(p => p.then(JSON.parse)));
  for (const [n, m, at, d, ref] of [['적도 켈빈파의 동진 속도', 0, 0.2, 40, P.c], ['첫째 적도 로스비파의 서진 속도', 1, 0.8, 80, -P.c / 3]]) { const v = E.speed(m, at, d); rows.push(row(`E: ${n}`, `${Math.abs(ref).toFixed(3)} m/s`, `${Math.abs(v).toFixed(3)} m/s (${pct(v, ref)})`, '±1 %', far(v, ref) <= 0.01)); }
  rows.push(row('E: 장파 근사의 위상속도 오차 (주기 3.5년, n = 1~59)', '0', `${(q.longwave * 100).toFixed(3)} %`, '1 % 이하', q.longwave <= 0.01));
  for (const [n, k] of [['동쪽 벽에서 켈빈파 → 로스비파', 'east'], ['서쪽 벽에서 로스비파 → 켈빈파', 'west']]) { const v = E.reflect(k); rows.push(row(`E: 반사 계수: ${n}`, '0.707', `${v.toFixed(3)} (${pct(v, Math.SQRT1_2)})`, '±1 %', far(v, Math.SQRT1_2) <= 0.01)); }
  const st = E.steady(), top = Math.max(...q.steady.map(Math.abs)), d = Math.max(...st.h.map((v, i) => Math.abs(v - q.steady[i]))) / top;
  rows.push(row('E: 일정한 바람의 정상 응답 (독립 계산)', `서쪽 끝 ${q.steady[0].toFixed(2)} m, 동쪽 끝 ${q.steady.at(-1).toFixed(2)} m`, `${st.h[0].toFixed(2)} m, ${st.h.at(-1).toFixed(2)} m (최대 차이 ${(d * 100).toFixed(2)} %)`, '1 % 이하', d <= 0.01));
  rows.push(row('E: 정상 상태의 힘의 균형 g′∂h/∂x = τ/(ρ₀H)', '1', q.balance.toFixed(3), '±5 %', Math.abs(q.balance - 1) <= 0.05));
  const coupled = (tag, atm, ref) => S.forEach(s => { const [g, T] = ref[`${mu(atm, s)}`], r = E.linear(mu(atm, s), atm); rows.push(row(`${tag}: 결합 모드 s = ${s}: 주기와 성장률 (독립 고유값)`, `${T.toFixed(2)}년, ${g.toFixed(3)}/년`, `${r.period.toFixed(2)}년 (${pct(r.period, T)}), ${r.growth.toFixed(3)}/년, 깊이 편차 ${r.hm.toExponential(1)} m 이하`, '주기 ±2 %, 성장률 ±0.03/년 (|기준| ≥ 0.05/년이면 부호 일치), 깊이 편차 0.4 m 이하', T > 0 && far(r.period, T) <= 0.02 && Math.abs(r.growth - g) <= 0.03 && (Math.abs(g) < 0.05 || r.growth * g > 0) && r.hm <= 0.4)); });
  const finite = (tag, atm) => { const a = E.cycle({ atm }); for (const [n, o] of [['시간 간격 1/2', { dt: 3 * 3600 }], ['격자 간격 1/2', { nx: 348, dt: 3 * 3600 }]]) { const b = E.cycle({ atm, ...o }); rows.push(row(`${tag}: 유한 진폭 진동: ${n}과 비교`, `진폭 ${b.amp.toFixed(3)} K, 주기 ${b.period.toFixed(3)}년`, `${a.amp.toFixed(3)} K (${pct(a.amp, b.amp)}), ${a.period.toFixed(3)}년 (${pct(a.period, b.period)})`, '±2 %', far(a.amp, b.amp) <= 0.02 && far(a.period, b.period) <= 0.02)); } };
  const mirror = (tag, atm) => { const m = E.mirror(atm); rows.push(row(`${tag}: 초기 바람의 부호를 바꾸면 편차의 부호만 바뀜`, '0', m.toExponential(1), '10⁻¹⁰ 이하', m <= 1e-10)); };
  coupled('E', 'stat', ms); finite('E', 'stat'); mirror('E', 'stat');
  const g = E.gill(), names = ['u′', 'v′', '하층 수렴 ε_a p′ + F_aD₀'];
  g.f.forEach((h, k) => h.forEach((a, w) => { const b = gq.f[k][w], top = Math.max(...b.map(Math.abs)); let d = 0; a.forEach((v, i) => { d = Math.max(d, Math.abs(v - b[i])); });
    rows.push(row(`G: Gill 정상해 ${names[w]} (${k ? '1 K 일정' : 'cos²'} 가열, 독립 그린 함수)`, `최대 크기 ${top.toFixed(4)}`, `최대 차이 ${(d / top).toExponential(1)}`, '10⁻⁹ 이하', d / top <= 1e-9)); }));
  const sm = E.seam(); for (const [k, n] of [['c', '하층 수렴 ε_a p′ + F_aD₀'], ['v', 'v′']]) rows.push(row(`G: 해안에서 이어짐: ${n} (1 K 일정 가열, 모든 줄)`, '평활 전 ' + (k === 'c' ? '120 %' : '74 %'), `이웃 칸 차이 최대 / 화면 최대 ${(sm[k] * 100).toFixed(1)} %`, '20 % 이하', sm[k] <= 0.2));
  const dp = Math.max(...g.ga.map((v, m) => Math.abs(v - gq.ga[m])), ...g.gb.map((v, m) => Math.abs(v - gq.gb[m]))) / Math.abs(gq.gb[0]);
  rows.push(row('G: 해양 강제의 사영 계수 a_m, b_m (m = 0~60, 닫힌 꼴)', `a₀ = ${gq.ga[0].toFixed(6)}, b₀ = ${gq.gb[0].toFixed(6)}`, `${g.ga[0].toFixed(6)}, ${g.gb[0].toFixed(6)} (최대 차이 ${dp.toExponential(1)})`, '|b₀|의 10⁻⁶ 이하', dp <= 1e-6));
  coupled('G', 'gill', mg); finite('G', 'gill'); mirror('G', 'gill');
  const [a30, b30] = mg[`${P.muG}`], [a45, b45] = m45[`${P.muG}`];
  rows.push(row('G: 해양 모드 절단 (독립 고유값, N = 30과 45, s = 1)', `N = 45: ${b45.toFixed(3)}년, ${a45.toFixed(4)}/년`, `N = 30: ${b30.toFixed(3)}년 (${pct(b30, b45)}), ${a30.toFixed(4)}/년`, '주기 ±0.5 %, 성장률 ±0.01/년', far(b30, b45) <= 0.005 && Math.abs(a30 - a45) <= 0.01));
  const tr = E.truncation(); rows.push(row('G: 해양 모드 절단 (기본 실험 4년의 h, |y| ≤ 3,000 km, N = 30과 45)', '0', `상대 L2 차이 ${(tr * 100).toFixed(2)} %`, '3 % 이하', tr <= 0.03));
  return rows;
};
