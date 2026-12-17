// 지도형 모델의 빠른 검사. 독립 계산과의 비교는 scripts/verify.mjs가 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FFT2 } from '../web/core/fft.js';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);
test('FFT: 갔다가 돌아오면 원래 값, 한 파동은 계수 하나', () => {
  const n = 32, f = new FFT2(n), a = Float64Array.from({ length: n * n }, (_, p) => Math.cos(2 * Math.PI * (3 * (p % n) + 5 * Math.floor(p / n)) / n)), b = new Float64Array(n * n), c = a.slice(); f.run(a, b, false);
  below(Math.abs(a[5 * n + 3] - 0.5), 1e-14, '계수'); f.run(a, b, true); below(Math.max(...a.map((v, i) => Math.abs(v - c[i]))), 1e-13, '왕복');
});
if (fs.existsSync('web/sims/rossby-wave/model.js')) { const R = await import('./rossby.mjs');
  test('로스비파: 이동 속도가 해석해와 같다', () => { const r = R.free({}, 3); below(Math.abs(r.c - r.cth), 0.01, '°/일'); below(r.err, 1e-3, 'L2'); });
  test('로스비파: 정상파 조건에서 제자리에 선다', () => below(Math.abs(R.free({ U: 2 * R.OMEGA * R.A / 28 }, 5).moved), 0.05, '°'));
  test('순압 흐름: 에너지, 엔스트로피, 각운동량 보존', () => { const c = R.conserve(1); below(c.energy, 1e-4, '에너지'); below(c.enstrophy, 1e-3, '엔스트로피'); below(c.am, 1e-10, '각운동량'); }); }
if (fs.existsSync('web/sims/cyclone/model.js')) { const Q = await import('./cyclone.mjs');
  test('경압 불안정: 균일 시어 성장률이 해석해와 1 % 안', () => { // 고유벡터 ψ₁/ψ₂ = (K²+F)/F − ΔU/c, c = (ΔU/2)(1 + is)
    const c = Q.shearCases()[1], k2 = c.k ** 2, s = Math.sqrt((2 * c.F - k2) / (2 * c.F + k2)), r = Q.shear(c, { v1: [(k2 + c.F) / c.F - 2 / (1 + s * s), 2 * s / (1 + s * s)], c: 15 }, 2); below(Math.abs(r.sigma / (c.k * 15 * s) - 1), 0.01, '성장률'); below(Math.abs(r.c / 15 - 1), 0.01, '속도'); });
  test('두 층 준지균: 에너지와 위치 엔스트로피 보존', () => { const c = Q.conserve(0.5); below(c[0], 1e-4, '에너지'); below(Math.max(c[1], c[2]), 1e-3, '엔스트로피'); }); }
