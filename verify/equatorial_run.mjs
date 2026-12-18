// 적도 가열 반응의 계산 하나: node verify/equatorial_run.mjs '<json>' → 요약 JSON (명세 docs/specs/17-equatorial-heating.md)
// {mode: 'kelvin'} : E1. {mode: 'steady', tau [일], a, dx [m], dt [s], nref: [N, …], gill} : E2~E9
import fs from 'node:fs';
import { Equatorial, DAY, BETA, C, LX, LS, LH, TS } from '../web/sims/equatorial-heating/physics.js';
import { python } from './util.mjs';
import model from '../web/sims/equatorial-heating/model.js';

const q = JSON.parse(process.argv[2]);
const out = {};

if (q.mode === 'kelvin') {
  const s = new Equatorial({ tau: Infinity, heat: false }), { nx, ny, dx, xc, yc } = s, [u, v, p] = s.S, k = 2 * Math.PI / LX;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const e = Math.exp(-BETA * yc[j] ** 2 / (2 * C)); u[j * nx + i] = Math.cos(k * (xc[i] - dx / 2)) * e; p[j * nx + i] = C * Math.cos(k * xc[i]) * e; }
  const E0 = s.energy(), rec = 6 * 3600 / s.cfg.dt, ph = [], ts = []; let vr = 0, de = 0;
  const look = () => {
    const a = (ny / 2 - 1) * nx, b = (ny / 2) * nx; let re = 0, im = 0;
    for (let i = 0; i < nx; i++) { const f = 0.5 * (p[a + i] + p[b + i]); re += f * Math.cos(k * xc[i]); im -= f * Math.sin(k * xc[i]); }
    let th = Math.atan2(im, re); if (ph.length) { while (th - ph.at(-1) > Math.PI) th -= 2 * Math.PI; while (th - ph.at(-1) < -Math.PI) th += 2 * Math.PI; }
    ph.push(th); ts.push(s.t);
    let mu = 0, mv = 0; for (const x of u) mu = Math.max(mu, Math.abs(x)); for (const x of v) mv = Math.max(mv, Math.abs(x));
    vr = Math.max(vr, mv / mu); de = Math.max(de, Math.abs(s.energy() / E0 - 1));
  };
  look();
  for (let n = 1; n <= 10 * DAY / s.cfg.dt; n++) { s.step(); if (n % rec === 0) look(); }
  const m = ts.length, tb = ts.reduce((a, b) => a + b) / m, pb = ph.reduce((a, b) => a + b) / m;
  let sxy = 0, sxx = 0; for (let n = 0; n < m; n++) { sxy += (ts[n] - tb) * (ph[n] - pb); sxx += (ts[n] - tb) ** 2; }
  Object.assign(out, { speed: -sxy / sxx / k, vr, de, turns: (ph[0] - ph.at(-1)) / (2 * Math.PI), ok: s.health().ok, cfl: s.omegaDt() });
} else {
  // 화면과 같은 생성 함수를 쓴다. nref가 비면 화면 진단만 (30일)
  const s = model.make({ tau: q.tau, a: q.a }, { dx: q.dx, dt: q.dt }), { nx, ny, dx, yc, yv } = s, T = q.nref.length ? 16 * q.tau * DAY : 30 * DAY;
  const t0 = Date.now(); while (s.t < T - 1e-6 * s.cfg.dt) { s.step(); if (Math.abs(s.t - 30 * DAY) < 1e-6 * s.cfg.dt) out.screen = model.diag(s); } out.sec = (Date.now() - t0) / 1e3;
  const ms = s.mass(); Object.assign(out, { t: s.t, mass: Math.abs(ms.m / ms.steady - 1), tend: s.tendency(), ok: s.health().ok, cfl: s.omegaDt(), end: model.diag(s) });
  if (!q.nref.length) { process.stdout.write(JSON.stringify(out)); process.exit(0); }
  const M = { u: s.S[0], v: s.S[1], p: s.S[2] };
  const refs = [];
  for (const N of q.nref) {
    const tag = `tmp/eqh_${q.tau}_${q.a}_${dx}_${N}_${process.pid}`;
    fs.writeFileSync(tag + '_in.json', JSON.stringify({ tau: q.tau * DAY, a: q.a, dx, nref: N, gill: q.gill && N === q.nref[0] }));
    await python(['verify/equatorial_heating.py', tag + '_in.json', tag + '_out.json']);
    const r = JSON.parse(fs.readFileSync(tag + '_out.json')); fs.rmSync(tag + '_in.json'); fs.rmSync(tag + '_out.json');
    const flat = o => ({ u: Float64Array.from(o.u.flat()), v: Float64Array.from(o.v.flat()), p: Float64Array.from(o.p.flat()) });
    refs.push({ N, f: flat(r), gill: r.gill ? flat(r.gill) : null, check: r.check });
  }
  // |y| ≤ 4,000 km의 상대 L2 차이 (u, φ는 칸 중심 줄, v는 면 줄)
  const rows = (ys, lim = 4e6) => ys.map((y, j) => Math.abs(y) <= lim + 1 ? j : -1).filter(j => j >= 0);
  const RC = rows(Array.from(yc)), RV = rows(Array.from(yv));
  const l2 = (a, b, R) => { let e = 0, n = 0; for (const j of R) for (let i = 0; i < nx; i++) { const c = j * nx + i; e += (a[c] - b[c]) ** 2; n += b[c] ** 2; } return Math.sqrt(e / n); };
  const err = (a, b) => ({ u: l2(a.u, b.u, RC), v: l2(a.v, b.v, RV), p: l2(a.p, b.p, RC) });
  const R0 = refs[0];
  out.err = err(M, R0.f); out.check = R0.check;
  if (refs[1]) out.refgrid = err(refs[1].f, R0.f);
  // 감쇠 길이 (명세 E9): 적도 줄은 가운데 두 칸 중심 줄의 평균, u는 칸 중심으로 평균
  const xc = s.xc, eqrow = (f, cu) => { const a = (ny / 2 - 1) * nx, b = (ny / 2) * nx, o = new Float64Array(nx); for (let i = 0; i < nx; i++) { const ip = (i + 1) % nx; o[i] = cu ? 0.25 * (f[a + i] + f[a + ip] + f[b + i] + f[b + ip]) : 0.5 * (f[a + i] + f[b + i]); } return o; };
  const fit = (g, x0, x1) => { const I = []; for (let i = 0; i < nx; i++) if (xc[i] >= x0 - 1 && xc[i] <= x1 + 1) I.push(i); const X = I.map(i => xc[i]), Y = I.map(i => Math.log(Math.abs(g[i]))), xb = X.reduce((a, b) => a + b) / X.length, yb = Y.reduce((a, b) => a + b) / Y.length; let sxy = 0, sxx = 0; X.forEach((x, n) => { sxy += (x - xb) * (Y[n] - yb); sxx += (x - xb) ** 2; }); return sxy / sxx; };
  const decay = f => {
    if (q.a === 0) {
      const ph = eqrow(f.p), uu = eqrow(f.u, true), w = ph.map((x, i) => x / C - uu[i]);
      return { east: -1 / fit(ph, LH, LH + 5 * LS) / 1e3, west: 1 / fit(w, -LH - 3 * LS, -LH) / 1e3 };
    }
    let jn = 0; for (let j = 0; j < ny; j++) if (Math.abs(yc[j] - Math.sqrt(6) * LS) < Math.abs(yc[jn] - Math.sqrt(6) * LS)) jn = j;
    const js = ny - 1 - jn, g = new Float64Array(nx); for (let i = 0; i < nx; i++) g[i] = 0.5 * (f.p[jn * nx + i] - f.p[js * nx + i]);
    return { west: 1 / fit(g, -LH - 2 * LS, -LH) / 1e3, y: yc[jn] / 1e3 };
  };
  out.decay = { model: decay(M), ref: decay(R0.f) };
  if (R0.gill) { out.decay.gill = decay(R0.gill); out.gill = { model: err(M, R0.gill), ref: err(R0.f, R0.gill) }; }
  out.eps = TS / (q.tau * DAY);
}
process.stdout.write(JSON.stringify(out));
