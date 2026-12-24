// 엘니뇨·라니냐의 빠른 검사 (명세 09b). 결합 모드, 격자와 시간 간격은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from './enso.mjs';
const near = (v, ref, tol, what) => assert.ok(Math.abs(v / ref - 1) <= tol, `${what}: ${v}, 기준 ${ref}`);
test('직사각형 대양: 적도 켈빈파와 첫째 로스비파의 이동 속도 (C1, C2)', () => { near(E.speed(0, 0.3, 1e6, 40), 2.5, 0.01, '켈빈파'); near(E.speed(1, 0.6, 1.5e6, 60), -0.9591 * 2.5 / 3, 0.02, '로스비파'); });
test('실제 해안: 이어진 바다마다 부피 보존 (C6, 60일)', () => assert.ok(E.volume(60).worst <= 1e-11));
test('실제 해안: 코리올리 힘이 일을 하지 않음 (C16)', () => assert.ok(E.coriolis() <= 1e-12));
test('실제 해안: 지도를 동서로 옮겨도 같은 결과 (C13, 30일)', () => assert.ok(E.shifted(137, 30) <= 1e-9));
test('태평양의 칸: 인도양, 카리브해, 멕시코만이 섞이지 않고 값이 모두 유한 (C10)', () => { const r = E.picture({ atm: 'gill', mu: E.base('gill') }, 0.25); assert.equal(r.bad, 0); assert.equal(r.out, 0); });
test('Gill 대기: 가열 서쪽의 서풍, 가열 위의 수렴, 대양 밖의 하강, 해안에서 이어짐 (G7)', () => { const { f, seam } = E.gill(), [u, , c] = f[0], j = 89 * 400; assert.ok(u[j + 200] > 0); assert.ok(c[j + 292] > 0); assert.ok(c[j + 50] < 0); assert.ok(seam.c <= 0.2 && seam.v <= 0.2); });
