// 해륙풍 계산 하나: node verify/breeze_run.mjs '<json>' → 요약 JSON (명세 docs/specs/20-sea-breeze.md)
// {dT, lat, N, hours, o: {f, K0, A, linf, side, L, F: 'one'}, noise: 처음 b 교란의 진폭, at: [비교할 시각 h], ref: 'linear'|'nonlinear'|'column', res}
import fs from 'node:fs';
import { SeaBreeze, TH0, G } from '../web/sims/sea-breeze/physics.js';
import { python } from './util.mjs';
const q = JSON.parse(process.argv[2]), o = { ...q.o }; if (o.F === 'one') o.F = () => 1;
const s = new SeaBreeze({ dT: q.dT, lat: q.lat, N: q.N }, o), { nx, nz, xc, zc } = s, per = Math.round(600 / s.cfg.dt);
const I = [], K = []; for (let i = 0; i < nx; i++) if (Math.abs(xc[i]) <= 150e3) I.push(i); for (let k = 0; k < nz; k++) if (zc[k] <= 3000) K.push(k);
const take = (K1 = K, I1 = I) => Object.fromEntries(['u', 'v', 'w', 'b'].map(n => { const f = s.at(n); return [n, K1.flatMap(k => I1.map(i => f(s.id(i, k), k)))]; }));
if (q.noise) { let r = 1; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { r = r * 48271 % 2147483647; s.b[s.id(i, k)] = q.noise * (2 * r / 2147483647 - 1); } } // B11의 처음 교란
else if (o.F) { let m = 0; for (let k = 0; k < nz; k++) m += 5 * Math.cos(Math.PI * zc[k] / 1e4) * s.dz[k] / 1e4; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = s.id(i, k); s.v[c] = 5; if (i) s.u[c] = 5 * Math.cos(Math.PI * zc[k] / 1e4) - m; } } // B6의 처음 바람
const b0 = s.total(), snap = {}, hist = [], wmax = []; let cfl = 0, ok = true, wind = 0;
/** 해안(x = 0)의 u 또는 v를 고도 z로 보간 */
const coast = (n, z) => { const i = xc.findIndex(x => x > 0), at = k => n === 'u' ? s.u[s.id(i, k)] : 0.5 * (s.v[s.id(i, k)] + s.v[s.id(i - 1, k)]); let k = 0; while (zc[k + 1] < z) k++; const a = (z - zc[k]) / (zc[k + 1] - zc[k]); return (1 - a) * at(k) + a * at(k + 1); };
for (let m = 1; m <= q.hours * 6 && ok; m++) {
  for (let j = 0; j < per; j++) { s.step(); if (j % 10 === 9) { const h = s.health(); cfl = Math.max(cfl, h.cfl); ok = ok && h.ok; } }
  let um = 0, xm = 0; for (let k = 0; k < K.length; k++) for (const i of I) { const u = Math.abs(s.u[s.id(i, k)]); if (u > Math.abs(um)) { um = s.u[s.id(i, k)]; xm = s.xf[i]; } wind = Math.max(wind, u, Math.abs(s.v[s.id(i, k)]), Math.abs(s.w[s.id(i, k)])); }
  let wm = 0; for (const k of K) for (const i of I) wm = Math.max(wm, Math.abs(s.w[s.id(i, k)])); wmax.push(wm);
  let hf = 0; for (let i = 0; i < nx; i++) if (xc[i] > 0 && xc[i] < 150e3) hf = Math.max(hf, Math.abs(s.o.K0 * (s.bsurf(s.t) * s.F[i] - s.b[s.id(i, 0)]) / s.Zw[0]) * 1.2 * 1004 * TH0 / G);
  hist.push([m / 6, coast('u', 100), coast('v', 100), um, xm, s.front(), hf]);
  if ((q.at || []).includes(m / 6)) snap[m * 600] = take();
}
// 24~48시간 (u, v)가 하루 평균 둘레로 도는 누적 회전각 [°]. 수학 각도 atan2(v, u)이므로 시계 방향이 음
let turn = 0; const H = hist.filter(h => h[0] >= 24 - 1e-9), um = H.slice(1).reduce((s, h) => s + h[1], 0) / (H.length - 1), vm = H.slice(1).reduce((s, h) => s + h[2], 0) / (H.length - 1);
for (let i = 1; i < H.length; i++) { const a = Math.atan2(H[i][2] - vm, H[i][1] - um) - Math.atan2(H[i - 1][2] - vm, H[i - 1][1] - um); turn += Math.atan2(Math.sin(a), Math.cos(a)); }
const out = { ok, cfl, gw: s.gw(), mean: [um, vm], urange: H.length ? [Math.min(...H.map(h => h[1])), Math.max(...H.map(h => h[1]))] : null, wind, wmax, turn: turn * 180 / Math.PI, hist, budget: Math.abs(s.total() - b0 - s.heat + s.lost) / (s.heatAbs || 1) };
if (q.ref) {
  const f = `tmp/sb_${process.pid}.json`, c = { dT: q.dT, lat: q.lat, N: q.N, K0: s.o.K0, A: s.o.A, L: s.o.L, xw: s.o.xw, linf: s.o.linf, t: q.at.map(h => h * 3600), x: I.map(i => xc[i]), z: K.map(k => zc[k]), zf: Array.from(s.zf), res: q.res || {} };
  const ask = async (kind, d) => { fs.writeFileSync(f, JSON.stringify(d)); const r = JSON.parse(await python(['verify/sea_breeze.py', kind, f])); fs.rmSync(f); return r; };
  const l2 = (a, b) => { let e = 0, n = 0; for (let i = 0; i < a.length; i++) { e += (a[i] - b[i]) ** 2; n += b[i] ** 2; } return Math.sqrt(e / n); }, flat = r => Object.fromEntries(Object.entries(r).map(([n, v]) => [n, v.flat()]));
  const R = await ask(q.ref, c); out.err = {};
  for (const [t, m] of Object.entries(snap)) {
    if (q.ref === 'column') { const mid = n => K.map((_, k) => m[n][k * I.length + (I.length >> 1)]); out.err[t / 3600] = Object.fromEntries(['b', 'u', 'v'].map(n => [n, l2(mid(n), R[t][n])])); continue; }
    const r = flat(R[t]); out.err[t / 3600] = Object.fromEntries(['u', 'v', 'w', 'b'].map(n => [n, l2(m[n], r[n])]));
  }
  const last = String(q.at.at(-1) * 3600);
  if (q.ref === 'nonlinear') out.nonlin = l2(flat((await ask('linear', { ...c, t: [+last], res: { nz: 64, nk: Math.round(1300 * s.o.L / 800e3) } }))[last]).u, flat(R[last]).u); // 이류를 뺀 해와의 차이
  if (q.res2) { const a = flat(R[last]), b = flat((await ask(q.ref, { ...c, res: q.res2 }))[last]); out.refgrid = Object.fromEntries(['u', 'v', 'w', 'b'].map(n => [n, l2(b[n], a[n])])); }
}
if (q.keep) { const I1 = I.filter(i => Math.abs(xc[i]) <= 100e3); out.x = I1.map(i => xc[i]); out.end = take(K, I1); }
process.stdout.write(JSON.stringify(out));
