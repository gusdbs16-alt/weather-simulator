// 습윤 공통 솔버의 빠른 검사 (짧은 시간). 전체 기준(명세 12 M1~M7, T1~T3)은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './moist.mjs';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);

test('습윤: 물과 난류가 없으면 건조 솔버와 비트 단위로 같음 (M1, 100스텝)', () => {
  for (const r of T.regression(100)) assert.ok(r.same, r.geom);
});
test('습윤: 대류셀 20분의 질량·물 보존과 양수 (M2, M5)', () => {
  const r = T.conserve({ q0: 14 }, 1200);
  below(r.mass, 1e-12, '건조 공기 질량'); below(r.water, 1e-12, '물 + 강수'); assert.equal(r.neg, 0, '음수 물');
});
test('습윤: 난류 계수의 해석값 (T1)', () => {
  for (const r of T.coefficients()) below(r.err, 1e-12, r.name);
});
test('습윤: 난류 연산자의 각운동량 보존과 소산 (T2, 1시간)', () => {
  for (const form of ['tensor', 'cm1']) { const r = T.turbOperator(1, form); below(r.amom, 1e-12, '각운동량 총량'); assert.ok(r.mono, '운동에너지 단조 감소'); below(r.solid, 1e-14, '강체 회전'); }
});
test('습윤: 불포화 공기의 아주 작은 구름물은 N_m²를 바꾸지 않음 (T4)', () => {
  const r = T.tinyCloud(); assert.equal(r.dN2, 0, JSON.stringify(r)); assert.equal(r.kvTiny, 0, JSON.stringify(r));
});
test('습윤: 옆 흡수층은 연직속도에만 작용함 (T5)', () => {
  const r = T.sideSponge(); assert.ok(r.side <= 1e-14 && r.w < 0.97 && r.top > 1e-5, JSON.stringify(r));
});
test('습윤: 따뜻하고 건조한 바다 위에서 θ, q_v 증가, 바람 감소 (T3)', () => {
  const r = T.surfaceSign(); assert.ok(r.dth > 0 && r.dq > 0 && r.du < 0, JSON.stringify(r));
});
test('습윤: BF02 습윤 기포가 100초에 상승을 시작함', () => {
  const s = T.bf02Solver(); while (s.t < 100 - 1e-9) s.step();
  const d = T.bubbleDiag(s); assert.ok(d.wmax > 2 && d.wmax < 4, `w 최대 ${d.wmax}`); assert.ok(s.health().ok);
});
test('습윤: 주기 경계는 대칭면을 쓴 반쪽 계산과 같고 질량, 물, 운동량을 보존함 (M8, 10분)', () => {
  const m = T.periodic.mirror(600); below(m.d, 1e-6, 'w 차이'); assert.ok(m.w > 0.4, `w ${m.w}`); // 기포가 움직였는지만 보는 조건 (10분의 w 최대 0.50 m/s; 2026-12-20에 0.5에서 0.4로, 검토 기록 20261219_cm1-ramp)
  const c = T.periodic.conserve(600); below(c.mass, 1e-12, '질량'); below(c.water, 1e-12, '물'); below(c.mom, 1e-12, 'x 운동량');
  below(T.periodic.shift(300), 1e-6, '평행 이동'); const r = T.periodic.still(300); below(Math.max(r.w, r.u), 1e-6, '시어가 있는 기본장');
});
