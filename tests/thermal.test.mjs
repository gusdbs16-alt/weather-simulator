// 열기포의 빠른 검사. 독립 코드와의 비교는 scripts/verify.mjs가 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './thermal.mjs';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);
test('열기포: 안정한 정지 대기는 정지를 유지', () => below(T.rest(6, 120), 1e-6, '최대 풍속'));
test('열기포: 질량과 온위 총량 보존', () => { const c = T.conserve(120); below(c.mass, 1e-12, '질량'); below(c.theta, 1e-12, '온위'); });
