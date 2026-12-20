// 산악파의 빠른 검사. 참조 해·CM1과의 비교는 scripts/verify.mjs가 한다 (명세 19)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Flow, jump, theta0, JX, JZ, DT } from '../web/sims/mountain-wave/physics.js';

const dev = s => { let d = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); d = Math.max(d, Math.abs(s.u[c] - s.ub[c]), Math.abs(s.w[c])); } return d; };
test('산악파: 산이 없으면 시어가 있는 통과류를 그대로 유지 (W1, 20스텝)', () => {
  const s = new Flow({ U0: 10, h: 0, S: 3e-3 }, { f: 0.5 }); for (let n = 0; n < 20; n++) s.step(); assert.ok(dev(s) <= 1e-9, `${dev(s)}`);
});
test('산악파: 바람이 없으면 산 위의 정지 대기를 유지 (W1b, 20스텝)', () => {
  const s = new Flow({ U0: 0, h: 2000, S: 0 }, { f: 0.5 }); for (let n = 0; n < 20; n++) s.step(); assert.ok(dev(s) <= 1e-8, `${dev(s)}`);
});
test('산악파: 질량 보존, 지면에서 흐름이 지면과 나란함, 풍하측 가속', () => {
  const s = new Flow({ U0: 10, h: 500, S: 0 }, { f: 0.5 }), m0 = s.totals().mass; for (let n = 0; n < 360; n++) s.step(); // 1시간
  assert.ok(Math.abs(s.totals().mass / m0 - 1) <= 1e-12); let e = 0; for (let i = 0; i < s.nx; i++) e = Math.max(e, Math.abs(s.Om[s.id(i, 0)])); assert.equal(e, 0);
  assert.ok(s.surface().umax > 11 && s.flux(3000) < 0, `${s.surface().umax}, ${s.flux(3000)}`);
});
test('산악파: 시간 간격은 h_m ≤ 1,200 m에서 3 s, 그보다 높으면 2 s', () => {
  assert.equal(new Flow({ U0: 10, h: 1200, S: 0 }).cfg.dt, 3); assert.equal(new Flow({ U0: 10, h: 1300, S: 0 }).cfg.dt, 2); assert.equal(DT(2000), 2);
});
test('산악파: 물뜀 진단 (상류 3 km 등온위선이 내려갔다가 되돌아오는 위치)', () => {
  // 등온위선 변위 d(x): 0~20 km에서 0 → −2 km, 20~40 km에서 −2 km, 40~45 km에서 0으로 되돌아옴. θ(x, z) = θ̄(z − d(x))
  const d = x => x < 20e3 ? -2000 * x / 20e3 : x < 40e3 ? -2000 : x < 45e3 ? -2000 * (45e3 - x) / 5e3 : 0, g = JX.map(() => 0);
  const th = JZ.flatMap(z => JX.map(x => theta0(z - d(x)))), j = jump(th, g);
  assert.ok(Math.abs(j.zmin - 1000) < 5 && j.jump, `${j.zmin}`); assert.ok(Math.abs(j.xJ - 42.5e3) <= 500, `${j.xJ}`);
  const weak = JZ.flatMap(z => JX.map(x => theta0(z - 0.5 * d(x)))); assert.equal(jump(weak, g).jump, false); // 2 km까지만 내려가면 물뜀이 아님
});
