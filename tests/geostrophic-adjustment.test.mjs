// 지균 조절의 빠른 시험 (맥에서 npm test). 전체 기준은 verify/geostrophic-adjustment.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { dispersion, conserve } from './geostrophic-adjustment.mjs';

test('지균 조절: 관성중력파 진동수 (6시간, G1의 짧은 판)', () => {
  const r = dispersion(2.5e6, { days: 0.25 });
  assert.ok(Math.abs(r.omega / r.exact - 1) < 1e-3, `${r.omega} vs ${r.exact}`);
});
test('지균 조절: 질량과 에너지 보존 (6시간, G2의 짧은 판)', () => {
  const r = conserve(0.25);
  assert.ok(r.mass < 1e-12 && r.energy < 1e-4, JSON.stringify(r));
});
