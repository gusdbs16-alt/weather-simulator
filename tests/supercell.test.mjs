// 슈퍼셀의 빠른 검사 (작은 격자, 짧은 시간). 전체 기준은 scripts/verify.mjs가 확인한다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './supercell.mjs';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);
test('슈퍼셀: 수평 교차항이 해석값과 일치 (S11)', async () => { const r = await T.analytic(); below(r.adv, 0.01, '이류'); below(r.d2, 0.01, 'D²'); below(r.str, 0.01, '응력 발산'); });
test('슈퍼셀: 기본장 유지 (32 × 32, 10분, 곡선 U_s = 40 m/s)', async () => { const r = await T.rest('curved', 40, 600, 32); below(Math.max(r.w, r.u, r.v), 1e-4, '바람 변화'); assert.equal(r.K, 0); });
test('슈퍼셀: 배정밀도 2차원 솔버와 일치 (5분, 난류 없음)', async () => { const r = await T.twoD(300, 'x'); below(r.w, 0.01, 'w'); below(r.th, 0.01, 'θ_m′'); });
