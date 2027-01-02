// 3차원 평균 바람의 판정 V1, V2, V4 (명세 22d). 첫 비교 전에 썼다. 판정의 정의와 기준은 명세에 있으며 여기서 바꾸지 않는다
// 사용: node verify/building-wind_vol.mjs <3차원 결과 폴더> <조합> <건물 없는 계산의 bw-run json> <OpenFOAM result.json 또는 -> [검증 표의 같은 조합 bw-run json 또는 -] [재현성용 3차원 결과 폴더]
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import * as P from '../web/sims/building-wind/physics.js';
import { levels3 } from './building-wind_levels.mjs';
import { row } from './util.mjs';
export const LIM = { D: 0.1, w: 0.05, E: 0.5, n: 50 }, ZT = 200, inX = x => x >= -80 && x <= 200, inB6 = (x, y) => inX(x) && Math.abs(y) <= 120;
const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length), f3 = v => Number.isFinite(v) ? v.toFixed(3) : '–', f2 = v => Number.isFinite(v) ? v.toFixed(2) : '–';

/** 저장한 3차원 평균 → { j, at(i, j, k) → [u, v, w] (셀 중심), spd(i, j, k) } */
export function readVol(dir, name) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`))), { nx, ny, nz, fields } = j.full, n = nx * ny, N = n * nz, b = fs.readFileSync(path.join(dir, `${name}.mean.f32`));
  if (b.length !== 4 * N * fields.length) throw new Error(`${name}: 길이 ${b.length}`);
  const F = k => new Float32Array(b.buffer, b.byteOffset + 4 * N * fields.indexOf(k), N), [u, v, w, s] = ['u', 'v', 'w', 'spd'].map(F), id = (i, q, k) => i + nx * (((q % ny) + ny) % ny + ny * k);
  const f = (a, i, q, k) => i < nx && k < nz ? a[id(i, q, k)] : a === w ? 0 : NaN; // 윗면의 w는 0
  return { j, at: (i, q, k) => [0.5 * (u[id(i, q, k)] + f(u, i + 1, q, k)), 0.5 * (v[id(i, q, k)] + v[id(i, q + 1, k)]), 0.5 * (w[id(i, q, k)] + f(w, i, q, k + 1))], spd: (i, q, k) => s[id(i, q, k)] };
}
/** V₀(z): 건물 없는 계산의 y 평균(y 전체)을 −80 ≤ x ≤ 200 m에서 평균한 벡터 (셀 중심) */
export function emptyProfile(r) {
  const { nx, nz, xc } = r, I = [...xc.keys()].filter(i => inX(xc[i])), m = (a, i, k) => a[i + nx * k], av = g => I.reduce((s, i) => s + g(i), 0) / I.length;
  return Array.from({ length: nz }, (_, k) => [av(i => 0.5 * (m(r.ymean.u, i, k) + m(r.ymean.u, i + 1, k))), av(i => m(r.ymean.v, i, k)), av(i => 0.5 * (m(r.ymean.w, i, k) + (k + 1 < nz ? m(r.ymean.w, i, k + 1) : 0)))]);
}
/** 견주는 칸의 목록: 다섯 층(과 지붕에 닿은 층)의 B6 영역, y = 0 단면(양옆 두 칸). 건물 안은 뺀다 */
export function places(full, boxes) {
  const { xc, yc, zc } = full, H = Math.max(...boxes.map(b => b.h)), L = levels3(zc, H), solid = (x, y, z) => boxes.some(b => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z < b.h);
  const I = [...xc.keys()].filter(i => inX(xc[i])), J = [...yc.keys()].filter(q => Math.abs(yc[q]) <= 120), C = J.filter(q => Math.abs(yc[q]) < 4), K = [...zc.keys()].filter(k => k >= 2 && zc[k] < ZT);
  if (C.length !== 2) throw new Error('y = 0 양옆 칸이 둘이 아니다');
  const layer = k => J.flatMap(q => I.filter(i => !solid(xc[i], yc[q], zc[k])).map(i => [[i, q, k]]));
  return { H, layers: L.test.map(k => ({ k, z: zc[k], cells: layer(k) })), roof: { k: L.roof, z: zc[L.roof], cells: layer(L.roof) }, section: { cells: K.flatMap(k => I.filter(i => !C.some(q => solid(xc[i], yc[q], zc[k]))).map(i => C.map(q => [i, q, k]))) } }; // 단면의 칸 하나는 두 셀의 평균
}
/** 한 자리의 값: a, b → 칸마다 [u, v, w]. ur, V0, th(바람 방향). E, E_w와 비교만 하는 양 */
export function score(A, B, V0, ur, th) {
  const D = (V, i) => V.map((v, q) => v - V0[i][q]), a = A.map(D), b = B.map(D), mag = v => Math.hypot(...v), c = Math.cos(th), s = Math.sin(th), al = d => d[0] * c + d[1] * s;
  const S = a.map((_, i) => i).filter(i => mag(a[i]) >= LIM.D * ur || mag(b[i]) >= LIM.D * ur), W = a.map((_, i) => i).filter(i => Math.abs(A[i][2]) >= LIM.w * ur || Math.abs(B[i][2]) >= LIM.w * ur), ext = (V, g) => [Math.min(...V.map(g)), Math.max(...V.map(g))].map(v => v / ur);
  return { n: S.length, E: rms(S.map(i => mag(a[i].map((v, q) => v - b[i][q])))) / rms(S.map(i => mag(b[i]))), nw: W.length, Ew: rms(W.map(i => A[i][2] - B[i][2])) / rms(W.map(i => B[i][2])), sign: S.filter(i => al(a[i]) * al(b[i]) > 0).length / S.length, signw: W.filter(i => A[i][2] * B[i][2] > 0).length / W.length, along: [ext(a, al), ext(b, al)], w: [ext(A, v => v[2]), ext(B, v => v[2])] };
}
const mean2 = l => l[0].map((_, q) => l.reduce((s, v) => s + v[q], 0) / l.length);
/** 이 모델의 3차원 평균과 견줄 것(other: 셀 [i, j, k] → [u, v, w])의 자리마다의 값 */
export function all(vol, other, boxes, V0, ur, dir) {
  const pl = places(vol.j.full, boxes), th = dir * Math.PI / 180, one = ({ cells }) => score(cells.map(c => mean2(c.map(q => vol.at(...q)))), cells.map(c => mean2(c.map(q => other(...q)))), cells.map(c => V0[c[0][2]]), ur, th);
  return { H: pl.H, layers: pl.layers.map(l => ({ z: l.z, ...one(l) })), section: one(pl.section), roof: { z: pl.roof.z, ...one(pl.roof) } };
}
/** 층의 후류 길이 [m]: y = ±2 m 두 칸의 평균 ⟨u⟩가 건물 뒷면부터 음에서 양으로 바뀌는 곳까지 (B6과 같은 정의) */
export function wake(at, full, k) {
  const C = [...full.yc.keys()].filter(q => Math.abs(full.yc[q]) < 4), I = [...full.xc.keys()].filter(i => full.xc[i] > P.D / 2 && full.xc[i] <= 200), u = I.map(i => mean2(C.map(q => at(i, q, k)))[0]);
  for (let n = 1; n < I.length; n++) if (u[n - 1] < 0 && u[n] >= 0) { const x = full.xc[I[n - 1]]; return x + (full.xc[I[n]] - x) * u[n - 1] / (u[n - 1] - u[n]) - P.D / 2; }
  return NaN;
}
/** OpenFOAM 결과(result.json의 vol) → 셀 [i, j, k]의 값. 필요한 칸이 없으면 멈춘다 */
export function foamAt(o, full) {
  if (!o.vol) throw new Error('OpenFOAM 결과에 평균 바람(vol)이 없다');
  const idx = (a, v) => { const k = a.reduce((b, x, n) => Math.abs(x - v) < Math.abs(a[b] - v) ? n : b, 0); if (Math.abs(a[k] - v) > 0.01) throw new Error(`OpenFOAM의 자리 ${v}에 맞는 셀이 없다`); return k; }, M = new Map(), memo = [new Map(), new Map(), new Map()], at = (q, a, v) => { if (!memo[q].has(v)) memo[q].set(v, idx(a, v)); return memo[q].get(v); };
  o.vol.x.forEach((x, c) => M.set(`${at(0, full.xc, x)},${at(1, full.yc, o.vol.y[c])},${at(2, full.zc, o.vol.z[c])}`, [o.vol.u[c], o.vol.v[c], o.vol.w[c]]));
  return (i, q, k) => { const v = M.get(`${i},${q},${k}`); if (!v || !v.every(Number.isFinite)) throw new Error(`OpenFOAM에 칸 (${full.xc[i]}, ${full.yc[q]}, ${full.zc[k]})의 값이 없다`); return v; };
}
/** V4: 저장한 3차원 평균의 고도 2.5 m와 검증 표의 같은 계산 (소수점 아래 넷째 자리까지 저장) → 다른 칸의 수와 최대 차 */
export function v4(vol, r) {
  const { nx, ny, zc } = vol.j.full, k = zc.findIndex(z => Math.abs(z - P.ZE) < 1e-3); let bad = 0, mx = 0, n = 0;
  if (r.plane.x.length !== nx || r.plane.y.length !== ny) throw new Error('V4: 격자가 다르다');
  for (let q = 0; q < ny; q++) for (let i = 0; i < nx; i++) { const c = i + nx * q; vol.at(i, q, k).slice(0, 2).concat(vol.spd(i, q, k)).forEach((v, m) => { const t = r.plane[['u', 'v', 'spd'][m]][c]; if (!Number.isFinite(v) || t === null) return; n++; const d = Math.abs(+v.toFixed(4) - t); if (d > 1e-9) bad++; if (d > mx) mx = d; }); }
  return { n, bad, max: mx };
}
/** 판정표의 행 */
export function rows(nm, s, { wakes = null, v4: f = null, rep = null } = {}) {
  const out = [], P3 = [...s.layers.map(l => [`고도 ${l.z.toFixed(1)} m`, l]), ['y = 0 단면', s.section]], e = a => a.map(f2).join('~');
  for (const [at, l] of P3) {
    out.push(row(`V1 ${nm}, ${at}: 건물이 만든 평균 바람 변화의 상대 오차 E (${l.n}칸)`, '0', f3(l.E), `${LIM.E} 이하`, l.E <= LIM.E)); // 칸이 없으면 E가 NaN이라 미달로 남는다
    out.push(l.nw < LIM.n ? row(`V2 ${nm}, ${at}: 연직 성분의 상대 오차 E_w. 칸이 ${l.nw}개뿐이라 판정하지 않음`, '0', f3(l.Ew), '–', null) : row(`V2 ${nm}, ${at}: 연직 성분의 상대 오차 E_w (${l.nw}칸)`, '0', f3(l.Ew), `${LIM.E} 이하`, l.Ew <= LIM.E));
  }
  for (const [at, l] of [...P3, [`지붕에 닿은 층 ${s.roof.z.toFixed(1)} m`, s.roof]]) out.push(row(`${nm}, ${at}: E; E_w; 바람 방향 변화 ÷ U_r의 범위 (이 모델, OpenFOAM); ⟨w⟩ ÷ U_r의 범위 (이 모델, OpenFOAM); 부호가 같은 칸의 비율 (바람 방향 변화, ⟨w⟩)`, '–', `${f3(l.E)}; ${f3(l.Ew)}; ${e(l.along[0])}, ${e(l.along[1])}; ${e(l.w[0])}, ${e(l.w[1])}; ${f2(l.sign)}, ${f2(l.signw)}`, '–', null));
  if (wakes) out.push(row(`${nm}: 층마다 후류 길이 (이 모델 / OpenFOAM, m)`, '–', wakes.map(([z, a, b]) => `${z.toFixed(0)} m: ${Number.isFinite(a) ? a.toFixed(0) : '없음'} / ${Number.isFinite(b) ? b.toFixed(0) : '없음'}`).join(', '), '–', null));
  if (rep) out.push(row(`${nm}: 겹치지 않는 두 평균으로 구한 같은 E (표본의 재현성; 층 차례, 단면)`, '–', [...rep.layers, rep.section].map(l => f3(l.E)).join(', '), '–', null));
  if (f) out.push(row(`V4 ${nm}: 3차원 평균의 고도 2.5 m와 검증 표의 같은 계산 (${f.n}개 값): 다른 값의 수; 최대 차 (m/s)`, '0; 0', `${f.bad}; ${f.max.toExponential(1)}`, '모두 같음', f.n > 0 && f.bad === 0));
  return out;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , dir, name, ef, of, mf = '-', rd = '-'] = process.argv, J = f => JSON.parse(fs.readFileSync(f)), vol = readVol(dir, name), { c, full, avg, dt } = vol.j, e = J(ef), r0 = e.value, q = e.inputs.args;
  if (q.kind !== 'main' || q.p !== null || q.dir !== c.dir || Math.abs(r0.dt - dt) > 1e-9 || (q.avg ?? P.T_AVG) !== avg) throw new Error('건물 없는 계산의 풍향, Δt, 평균 시간이 3차원 결과와 다르다');
  const bx = P.boxes({ layout: c.layout, H: c.H, W: c.W, S: c.S }), V0 = emptyProfile(r0), run = at => all(vol, at, bx, V0, r0.ur, c.dir), nm = `H ${c.H} m, W ${c.W} m, ${c.dir}°`, opt = {};
  if (mf !== '-') opt.v4 = v4(vol, J(mf).value);
  if (rd !== '-') opt.rep = run(readVol(rd, name).at);
  if (of === '-') { if (opt.v4) console.log(opt.v4); if (opt.rep) console.log(opt.rep); process.exit(0); }
  const at = foamAt(J(of), full); if (c.dir === 0) opt.wakes = levels3(full.zc, c.H).test.map(k => [full.zc[k], wake(vol.at, full, k), wake(at, full, k)]);
  const R = rows(nm, run(at), opt); for (const r of R) console.log(r.pass === null ? '비교' : r.pass ? '통과' : '미달', '|', r.name, '|', r.got, '|', r.tol); process.exitCode = R.some(r => r.pass === false) ? 1 : 0;
}
