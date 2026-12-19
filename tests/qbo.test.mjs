// 준2년 진동의 빠른 시험 (맥에서 npm test). 전체 기준은 verify/qbo.mjs (명세 docs/specs/18-qbo.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Qbo, YEAR } from '../web/sims/qbo/physics.js';

const run = (o, years) => { const s = new Qbo(o); const n = Math.round(years * YEAR / s.cfg.dt); let q = 0; for (let i = 0; i < n; i++) { s.step(); q = Math.max(q, s.budget()); } return { s, q }; };

test('준2년 진동: 운동량 수지 (2년, Q1의 짧은 판)', () => {
  const { q } = run({}, 2);
  assert.ok(q <= 1e-10, `${q}`);
});
test('준2년 진동: 처음 섭동의 부호를 바꾸면 해의 부호만 바뀐다 (2년, Q6의 짧은 판)', () => {
  const a = run({ sign: 1 }, 2).s, b = run({ sign: -1 }, 2).s; let m = 0, u = 0;
  for (let k = 0; k < a.K; k++) { m = Math.max(m, Math.abs(a.u[k] + b.u[k])); u = Math.max(u, Math.abs(a.u[k])); }
  assert.ok(m / u <= 1e-12, `${m / u}`);
});
test('준2년 진동: 감쇠율은 임계 고도에서 연속이고 상한을 넘지 않는다', () => {
  const s = new Qbo({}); const c = 30, eps = 1e-9;
  assert.equal(s.g(c, c - eps), s.gmax); assert.equal(s.g(c, c + eps), s.gmax); assert.equal(s.g(-c, -c - eps), s.gmax);
  assert.ok(Math.abs(s.g(c, 0) - 0.02 * (1 / 864000) / (2 * Math.PI / 4e7 * 900)) < 1e-15);
});
