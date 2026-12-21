// 엘니뇨·라니냐의 빠른 검사. 독립 고유값과의 비교는 scripts/verify.mjs가 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from './enso.mjs';
import { P } from '../web/sims/enso/physics.js';
const near = (v, ref, tol, what) => assert.ok(Math.abs(v / ref - 1) <= tol, `${what}: ${v}, 기준 ${ref}`);
test('적도 켈빈파와 로스비파의 이동 속도', () => { near(E.speed(0, 0.2, 40), P.c, 0.01, '켈빈파'); near(E.speed(1, 0.8, 80), -P.c / 3, 0.01, '로스비파'); });
test('벽에서의 파동 반사', () => { near(E.reflect('east'), Math.SQRT1_2, 0.01, '동쪽'); near(E.reflect('west'), Math.SQRT1_2, 0.01, '서쪽'); });
test('Gill 대기의 질량 수지', () => { const g = E.gill(); assert.ok(g.mass <= 1e-9, `상대 차 ${g.mass}`); assert.ok(Math.min(...g.q0) < 0 && Math.min(...g.q2) < 0, '가열에 대한 q₀, q₂는 음'); });
