// 3차원 평균 바람의 판정(명세 22d의 V1, V2, V4): 답을 아는 바람으로 판정 코드를 시험한다
import test from 'node:test'; import assert from 'node:assert/strict';
import * as P from '../web/sims/building-wind/physics.js';
import { all, rows, places, foamAt, emptyProfile, wake, v4, LIM } from '../verify/building-wind_vol.mjs';
const s = P.setup(P.mainGrid(), { boxes: P.boxes({}) }), full = { nx: s.nx, ny: s.ny, nz: s.nz, xc: [...s.xc], yc: [...s.yc], zc: [...s.zc] }, ur = 10, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const V0 = full.zc.map(z => [1.25 * Math.log(z / 0.03), 0, 0]), dist = (i, q, k) => Math.exp(-((full.xc[i] - 60) ** 2 + full.yc[q] ** 2) / 3000), D = (i, q, k) => [-5 * dist(i, q, k), 1.5 * dist(i, q, k), 2 * dist(i, q, k)];
const wind = f => (i, q, k) => D(i, q, k).map((d, m) => V0[k][m] + f * d), vol = { j: { full }, at: wind(1), spd: () => 0 }, score = (f, boxes = P.boxes({}), dir = 0) => all({ ...vol, at: wind(f) }, wind(1), boxes, V0, ur, dir), parts = r => [...r.layers, r.section];
test('E와 E_w: 같은 답 0, 건물이 없는 답 1, 반대 부호 2, 20 % 강한 답 0.2', () => {
  for (const [f, e] of [[1, 0], [0, 1], [-1, 2], [1.2, 0.2]]) for (const l of parts(score(f))) { near(l.E, e); near(l.Ew, e); }
  near(parts(score(-1))[0].sign, 0); near(parts(score(1))[0].signw, 1);
});
test('없는 바람을 만들면 E가 커진다 (한쪽만 문턱을 넘은 칸도 든다)', () => {
  const extra = (i, q, k) => wind(1)(i, q, k).map((v, m) => v + (m === 2 && full.xc[i] < -40 ? 3 : 0)), r = all({ ...vol, at: extra }, wind(1), P.boxes({}), V0, ur, 0); for (const l of r.layers) assert.ok(l.Ew > 1 && l.E > 0.5);
});
test('자리: 명세의 층 (H 80 m와 120 m), 건물 안은 뺌, 단면은 두 칸의 평균', () => {
  const a = places(full, P.boxes({})), b = places(full, P.boxes({ H: 120 })); assert.deepEqual(a.layers.map(l => +l.z.toFixed(1)), [9.8, 38, 78, 86, 98]); assert.deepEqual(b.layers.map(l => +l.z.toFixed(1)), [9.8, 58, 118, 126, 147.9]);
  assert.deepEqual(a.layers.map(l => l.cells.length), [4100, 4100, 4100, 4200, 4200]); assert.ok(a.section.cells.every(c => c.length === 2 && full.yc[c[0][1]] === -full.yc[c[1][1]]));
});
test('바람 방향: 45°의 변화는 (1, 1)/√2 성분으로 센다', () => { const at = (i, q, k) => [V0[k][0] + 3, 3, 0], r = all({ ...vol, at }, at, P.boxes({}), V0, ur, 45); near(r.layers[0].along[0][1], 0.3 * Math.SQRT2); });
test('판정표: 기준을 넘으면 미달, 견줄 변화가 없으면 통과로 적지 않음, V2의 칸이 적으면 판정하지 않음', () => {
  const c = r => r.filter(x => /^V[12]/.test(x.name)).map(x => x.pass); assert.ok(c(rows('시험', score(1))).every(Boolean)); assert.ok(c(rows('시험', score(0))).every(p => p === false));
  const flat = (i, q, k) => V0[k], z = all({ ...vol, at: flat }, flat, P.boxes({}), V0, ur, 0), R = rows('시험', z); assert.ok(R.filter(x => /^V1/.test(x.name)).every(x => x.pass === false)); assert.ok(R.filter(x => /^V2/.test(x.name)).every(x => x.pass === null)); assert.equal(LIM.E, 0.5);
});
test('OpenFOAM의 칸을 자리로 맞추고, 빠진 칸이 있으면 멈춘다', () => {
  const pl = places(full, P.boxes({})), cells = [...pl.layers, pl.roof].flatMap(l => l.cells).flat().concat(pl.section.cells.flat()), o = { vol: { x: [], y: [], z: [], u: [], v: [], w: [] } }; for (const [i, q, k] of cells) { const v = wind(1)(i, q, k); o.vol.x.push(full.xc[i]); o.vol.y.push(full.yc[q]); o.vol.z.push(+full.zc[k].toFixed(3)); ['u', 'v', 'w'].forEach((n, m) => o.vol[n].push(v[m])); }
  for (const l of parts(all(vol, foamAt(o, full), P.boxes({}), V0, ur, 0))) near(l.E, 0); const cut = { vol: Object.fromEntries(Object.entries(o.vol).map(([n, a]) => [n, a.slice(1)])) }; assert.throws(() => all(vol, foamAt(cut, full), P.boxes({}), V0, ur, 0), /값이 없다/);
});
test('V₀: 면의 값을 셀 중심으로 옮겨 −80~200 m에서 평균한다. 후류 길이, V4', () => {
  const { nx, nz } = full, m = f => Array.from({ length: nx * nz }, (_, c) => f(c % nx, Math.floor(c / nx))), e = emptyProfile({ nx, nz, xc: full.xc, ymean: { u: m((i, k) => s.xf[i] + k), v: m(() => 2), w: m((i, k) => s.zf[k]) } }); near(e[3][0], 60 + 3, 1e-3); near(e[3][1], 2); near(e[3][2], full.zc[3], 1e-3);
  near(wake(i => [full.xc[i] - 71, 0, 0], full, 5), 51, 1e-6); assert.ok(Number.isNaN(wake(() => [1, 0, 0], full, 5)));
  const n = full.nx * full.ny, r = { plane: { x: full.xc, y: full.yc, u: Array(n).fill(1.2346), v: Array(n).fill(0), spd: Array(n).fill(2) } }, q = { j: { full }, at: () => [1.23456, 0, 0], spd: () => 2 }; assert.deepEqual(v4(q, r), { n: 3 * n, bad: 0, max: 0 }); r.plane.u[7] = 1.2347; assert.equal(v4(q, r).bad, 1);
});
