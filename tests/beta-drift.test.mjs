// 베타 표류의 빠른 시험 (맥에서 npm test). 전체 기준은 verify/beta-drift.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './beta-drift.mjs';

test('베타 표류: f평면에서 움직이지 않고, β평면에서 북쪽 성분으로 출발 (3시간)', () => {
  const f = run({ Vm: 40, b: 1, lat: 20 }, { beta: 0 }, 3), b = run({ Vm: 40, b: 1, lat: 20 }, {}, 3);
  assert.ok(f.rows.at(-1).dist < 1000, JSON.stringify(f.rows.at(-1)));
  assert.ok(b.rows.at(-1).dy > 0 && b.rows.at(-1).dx < 0, JSON.stringify(b.rows.at(-1)));
});
