// 대류셀의 빠른 검사 (짧은 시간). 전체 기준(명세 13 C1~C7)은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './convective-cell.mjs';
test('대류셀: 10분 동안 계산이 안정하고 진단량이 유한함', () => {
  const r = T.run({ q0: 14 }, { tend: 600 });
  assert.ok(r.ok, '계산 상태'); assert.equal(r.rows.length, 11);
  for (const x of r.rows) for (const [k, v] of Object.entries(x)) assert.ok(Number.isFinite(v), `${k} = ${v}`);
});
