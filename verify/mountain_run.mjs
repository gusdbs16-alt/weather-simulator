// 산악파 계산 하나: node verify/mountain_run.mjs '<json>' → 요약 JSON (명세 docs/specs/19-mountain-wave.md)
// {U0, h, S [1/s], hours, f (격자 세분), ext (옆 경계를 더 멀리) [m], avg: [시작, 끝] 시간, fields: 표본 격자의 w, u′를 낼지, z: 운동량 플럭스 고도, jump: 물뜀 진단 격자의 평균 온위를 낼지}
import { Flow, JX, JZ } from '../web/sims/mountain-wave/physics.js';
const XS = Array.from({ length: 181 }, (_, i) => -30e3 + 500 * i), ZS = Array.from({ length: 40 }, (_, k) => 250 * (k + 1));
const q = JSON.parse(process.argv[2]), s = new Flow({ U0: q.U0, h: q.h, S: q.S }, { f: q.f || 1, ext: q.ext || 0 }), m0 = s.totals().mass, per = Math.round(600 / s.cfg.dt), [a, b] = q.avg || [q.hours, q.hours];
const pmin = s => { let m = Infinity; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); m = Math.min(m, s.p[c] + s.pb[c], s.R[c]); } return m; };
const add = (A, B) => { B.forEach((v, i) => { A[i] += v; }); return A; }, take = () => ({ w: s.sample(s.q('w'), XS, ZS), u: s.sample(s.q('up'), XS, ZS) });
let cfl = 0, ok = true, n = 0, um = 0, mean = null, over = null, thj = null; const series = [];
for (let m = 1; m <= q.hours * 6; m++) {
  for (let j = 0; j < per; j++) { s.step(); if (j % 10 === 0) { const h = s.health(); cfl = Math.max(cfl, h.cfl); ok = ok && h.ok; } }
  if (!ok) break;
  const sf = s.surface(), ov = s.overturn(), t = m / 6; series.push([t, sf.umax, sf.x, ov]); if (ov < -1e-3 && over === null) over = t;
  if (t >= a - 1e-9 && t <= b + 1e-9) { n++; um += sf.umax; if (q.fields) { const g = take(); mean = mean ? { w: add(mean.w, g.w), u: add(mean.u, g.u) } : g; } if (q.jump) { const g = s.sample(s.q('theta'), JX, JZ); thj = thj ? add(thj, g) : g; } }
}
let dev = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); dev = Math.max(dev, Math.abs(s.u[c] - s.ub[c]), Math.abs(s.w[c])); }
const end = take();
process.stdout.write(JSON.stringify({ ok: ok && pmin(s) > 0, cfl, mass: s.totals().mass / m0 - 1, dev, over, umax: um / n, series, flux: (q.z || []).map(z => s.flux(z)),
  mean: q.fields ? { w: Array.from(mean.w, v => v / n), u: Array.from(mean.u, v => v / n) } : null, end: q.fields ? { w: Array.from(end.w), u: Array.from(end.u) } : null, thj: thj ? Array.from(thj, v => v / n) : null }));
