// 스콜선의 빠른 검사 (짧은 시간, 좁은 영역). 전체 기준(명세 21 S1~S7)은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './squall-line.mjs';
import { diagnose } from '../web/sims/squall-line/physics.js';

test('스콜선: 기포가 없으면 시어가 있는 기본장을 유지함 (S1, 2분)', () => {
  const r = T.still({ tend: 120 }); assert.ok(r.w <= 1e-6 && r.u <= 1e-6 && r.th <= 1e-6 && r.qv <= 1e-9, JSON.stringify(r)); assert.equal(r.K, 0);
});
test('스콜선: 좁은 영역에서 10분 동안 계산이 안정하고 질량과 물을 보존함', () => {
  const r = T.run({ L: 100e3, tend: 600 }); assert.ok(r.ok); assert.equal(r.neg, 0); assert.ok(r.mass <= 1e-12 && r.water <= 1e-12, `${r.mass} ${r.water}`);
});
test('스콜선: 전선, 냉기풀 세기, 기울기의 진단이 만든 값과 같음', () => {
  // 300열 × 40층, Δ = 500 m. 열 200(전선)까지 최하층 4층에 θ_ρ′ = −3 K, 상승류는 아래 열 198, 위 열 188
  const nx = 300, nz = 40, pad = v => new Float64Array(46).fill(v), thr = new Float32Array(nx * nz), w = new Float32Array(nx * nz);
  for (let k = 0; k < 4; k++) for (let i = 100; i <= 200; i++) thr[k * nx + i] = -3;
  for (let k = 0; k < nz; k++) { const z = 250 + 500 * k; if (z > 1e3 && z < 3e3) w[k * nx + 198] = 5; if (z > 6e3 && z < 9e3) w[k * nx + 188] = 8; }
  const s = { nx, nz, dx: pad(500), dz: pad(500), xc: pad(250), zc1: Float64Array.from({ length: 46 }, (_, k) => 250 + 500 * (k - 3)), cfg: { g: 9.81 }, thdb: pad(300), qvb: pad(0), id: (i, k) => k, rainTotal: 0, field: n => (n === 'w' ? w : thr) }, st = {};
  const d = diagnose(s, st); assert.equal(d.front, 250 + 200 * 500); assert.equal(d.wl, 8); assert.ok(Math.abs(d.tilt + 5000) < 1e-6, d.tilt);
  assert.ok(Math.abs(d.C - Math.sqrt(2 * 9.81 * 3 / 300 * 2000)) < 1e-6, d.C);
  // 전선이 주기 경계를 넘어가도 이어짐
  st.j = 298; thr.fill(0); for (let i = 250; i < 306; i++) thr[i % nx] = -3; assert.equal(diagnose(s, st).front, 250 + 305 * 500);
});
