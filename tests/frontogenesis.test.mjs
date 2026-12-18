// 전선 형성의 빠른 시험 (맥에서 npm test). 전체 기준은 verify/frontogenesis.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, slope, MODES } from './frontogenesis.mjs';

test('전선 형성: 6시간 선형 성장률이 고유값과 1 % 안이고 에너지 수지가 닫힘', () => {
  const r = run(20, 1e-6, { days: 0.25, stop: false, budget: true }), s = slope(r.rows, 0, 6 * 3600), ref = MODES.find(m => m.UH === 20).sigma[0];
  assert.ok(Math.abs(s / ref - 1) < 0.01, `${s} ${ref}`);
  assert.ok(r.budget.resid < 5e-3, String(r.budget.resid));
  assert.ok(r.rows.every(q => q.sfc.R < 1.0001 && q.top.R < 1.0001));
});
