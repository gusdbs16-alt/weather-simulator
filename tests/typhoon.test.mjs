// 태풍의 빠른 검사 (짧은 시간). 전체 기준(명세 10 P1~P7)은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './typhoon.mjs';
test('태풍: 물리 과정 없는 균형 소용돌이 1시간 (P1의 짧은 판)', () => {
  const r = T.balanced(1); assert.ok(r.ok); assert.ok(r.dv <= 0.02, `V 변화 ${r.dv}`); assert.ok(r.wmax <= 0.05, `w ${r.wmax}`);
});
test('태풍: 기본 설정 2시간의 물 수지 (P2의 짧은 판)', () => {
  const r = T.budget(2 / 24); assert.ok(r.err <= 1e-10, `오차 ${r.err}`); assert.ok(r.evap > 0, '증발');
});
