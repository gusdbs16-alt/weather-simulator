// 슈퍼셀의 빠른 검사 (작은 격자, 짧은 시간). 전체 기준은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './supercell.mjs';
import { cells, center } from '../web/sims/supercell/physics.js';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);
test('슈퍼셀: 폭풍 UH의 세포 찾기 (강한 순서, 8 km 간격, 문턱 50 m²/s², 반평면, 주기)', () => {
  const n = 64, x = center(n, 1000), y = center(n, 1000), s = new Float64Array(n * n), put = (i, j, v) => { s[i + n * j] = v; };
  put(10, 40, -200); put(12, 41, -150); put(30, 50, -120); put(63, 40, -90); put(20, 10, -300); put(40, 40, -40); put(5, 5, 300); put(1, 62, 80); put(62, 62, 70);
  assert.deepEqual(cells(s, x, y, -1, false).map(c => c[2]), [-300, -200, -120, -90]); // (12, 41)은 (10, 40)에서 8 km 안, -40은 문턱 아래
  assert.deepEqual(cells(s, x, y, -1, true).map(c => c[2]), [-200, -120, -90]); // 시계 방향은 y > 0에서만
  assert.deepEqual(cells(s, x, y, 1, true).map(c => c[2]), [300]);
  assert.deepEqual(cells(s, x, y, 1, false), [[x[5], y[5], 300], [x[1], y[62], 80]]); // (62, 62)는 주기 경계를 넘어 (1, 62)에서 3 km
});
test('슈퍼셀: 수평 교차항이 해석값과 일치 (S11)', async () => { const r = await T.analytic(); below(r.adv, 0.01, '이류'); below(r.d2, 0.01, 'D²'); below(r.str, 0.01, '응력 발산'); });
test('슈퍼셀: 기본장 유지 (32 × 32, 10분, 곡선 U_s = 40 m/s)', async () => { const r = await T.rest('curved', 40, 600, 32); below(Math.max(r.w, r.u, r.v), 1e-4, '바람 변화'); assert.equal(r.K, 0); });
test('슈퍼셀: 배정밀도 2차원 솔버와 일치 (5분, 난류 없음)', async () => { const r = await T.twoD(300, 'x'); below(r.w, 0.01, 'w'); below(r.th, 0.01, 'θ_m′'); });
