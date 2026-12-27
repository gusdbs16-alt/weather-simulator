// 알려진 미달의 판정 (web/ui/misses.js): 이름과 값이 모두 같을 때만 인정한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { misses } from '../web/ui/misses.js';
const rep = { rows: [{ name: 'A1 통과', got: '1', pass: true }, { name: 'A2 비교', got: '2', pass: null }, { name: 'A3 미달 (0°)', got: '3.85', pass: false }, { name: 'A4 미달', got: '26 %', pass: false }] };
const A3 = { name: 'A3 미달', got: '3.85', text: 'a' }, A4 = { name: 'A4', got: '26 %', text: 'b' }, n = q => [q.bad.length, q.unknown.length, q.stale.length];
test('알려진 미달: 이름과 값이 모두 같을 때만 인정', () => {
  assert.deepEqual(n(misses(rep)), [2, 2, 0]);
  assert.deepEqual(n(misses(rep, [A3, A4])), [2, 0, 0]);
  assert.deepEqual(n(misses(rep, [A3])), [2, 1, 0], '새 미달');
  assert.deepEqual(n(misses(rep, [A3, { ...A4, got: '25.9 %' }])), [2, 1, 1], '값이 달라짐');
  assert.deepEqual(n(misses(rep, [A3, A4, { name: 'A1', got: '1' }])), [2, 0, 1], '통과한 항목을 적음');
});
