// 적도 가열 반응의 빠른 검사. 참조 해와의 비교는 scripts/verify.mjs가 한다 (명세 17)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Equatorial, C } from '../web/sims/equatorial-heating/physics.js';

const random = s => { let r = 12345; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647 - 0.5; for (const a of s.S) for (let k = 0; k < a.length; k++) a[k] = rnd(); const v = s.S[1]; for (let i = 0; i < s.nx; i++) { v[i] = 0; v[s.ny * s.nx + i] = 0; } };

test('감쇠와 가열이 없을 때 공간 이산식이 에너지를 보존함 (코리올리 평균의 전치 관계)', () => {
  const s = new Equatorial({ tau: Infinity, heat: false, dx: 500e3 }); random(s);
  const d = s.K[0]; s.rhs(s.S, d); const [u, v, p] = s.S; let dot = 0, n = 0;
  for (let k = 0; k < u.length; k++) { dot += u[k] * d[0][k] + p[k] * d[2][k] / (C * C); n += u[k] ** 2 + p[k] ** 2 / C ** 2; }
  for (let k = 0; k < v.length; k++) { dot += v[k] * d[1][k]; n += v[k] ** 2; }
  const norm = Math.sqrt(s.energy(d) / (s.dx * s.dy) * n);
  assert.ok(Math.abs(dot) / norm < 1e-13, `에너지 경향 / 노름 ${dot / norm}`);
});

test('발산의 영역 합이 0 (주기 경계와 벽)', () => {
  const s = new Equatorial({ tau: Infinity, heat: false, dx: 500e3 }); random(s);
  const d = s.K[0]; s.S[2].fill(0); s.rhs(s.S, d); let m = 0, a = 0; for (const x of d[2]) { m += x; a += Math.abs(x); }
  assert.ok(Math.abs(m) / a < 1e-12, `Σ∂φ/∂t / Σ|∂φ/∂t| = ${m / a}`);
});

test('대칭 가열(a = 0)의 반응은 u, φ가 적도 대칭, v가 반대칭', () => {
  const s = new Equatorial({ dx: 500e3, dt: 4800 }); for (let n = 0; n < 60; n++) s.step();
  const { nx, ny } = s, [u, v, p] = s.S; let e = 0, m = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * nx + i, b = (ny - 1 - j) * nx + i; e = Math.max(e, Math.abs(u[a] - u[b]), Math.abs(p[a] - p[b]) / C); m = Math.max(m, Math.abs(u[a])); }
  for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) e = Math.max(e, Math.abs(v[j * nx + i] + v[(ny - j) * nx + i]));
  assert.ok(e / m < 1e-12, `비대칭 성분 / 최대 ${e / m}`);
});
