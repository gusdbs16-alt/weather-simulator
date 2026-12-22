// 엘니뇨·라니냐의 빠른 검사. 독립 고유값과의 비교는 scripts/verify.mjs가 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from './enso.mjs';
import { P } from '../web/sims/enso/physics.js';
const near = (v, ref, tol, what) => assert.ok(Math.abs(v / ref - 1) <= tol, `${what}: ${v}, 기준 ${ref}`);
test('적도 켈빈파와 로스비파의 이동 속도', () => { near(E.speed(0, 0.2, 40), P.c, 0.01, '켈빈파'); near(E.speed(1, 0.8, 80), -P.c / 3, 0.01, '로스비파'); });
test('벽에서의 파동 반사', () => { near(E.reflect('east'), Math.SQRT1_2, 0.01, '동쪽'); near(E.reflect('west'), Math.SQRT1_2, 0.01, '서쪽'); });
test('Gill 대기: 가열 서쪽의 서풍, 가열 위의 수렴', () => { const { f } = E.gill(), [u, , c] = f[0], na = 400, j = 89; assert.ok(u[j * na + 200] > 0, '중앙태평양(180°)의 적도 서풍'); assert.ok(c[j * na + 292] > 0, '가열 중심의 수렴'); assert.ok(c[j * na + 50] < 0, '대양 밖의 하강'); });
test('Gill 대기: 가열 평활 (총량 보존, 해안에서 이어짐 G7)', () => { const r = E.seam(); assert.ok(Math.abs(r.sum - r.ocean) < 1e-9, '적도 한 바퀴 가열 총량'); assert.ok(r.c <= 0.2 && r.v <= 0.2, `G7 ${r.c}, ${r.v}`); });
