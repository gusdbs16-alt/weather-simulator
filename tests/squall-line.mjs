// 스콜선 시험 (명세 docs/specs/21-squall-line.md). 빠른 것은 squall-line.test.mjs, 전체 표는 verify/squall-line.mjs
import * as P from '../web/sims/squall-line/physics.js';

/** 5분마다의 진단. q: { dU, q0, 그 밖은 P.make의 opt와 tend } */
export function run({ dU = 20, q0 = 14, tend = P.TEND, ...opt } = {}) {
  const s = P.make({ dU, q0 }, opt), move = opt.move ?? dU, st = {}, rows = [], m0 = s.totals().mass, w0 = s.water(), every = Math.round(300 / s.cfg.dt); let ok = true;
  const sample = () => rows.push({ t: Math.round(s.t), ...P.diagnose(s, st) });
  sample(); while (s.t < tend - 1e-9) { for (let n = 0; n < every; n++) s.step(); sample(); ok &&= s.health().ok; }
  let neg = 0; for (const Q of s.Q) for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) if (Q[s.id(i, k)] < 0) neg++;
  return { rows, ok, move, mass: Math.abs(s.totals().mass / m0 - 1), water: Math.abs((s.water() + s.rainTotal) / w0 - 1), neg, fixed: s.rainTotal > 0 ? s.fixed / s.rainTotal : 0 };
}
/** 명세 21의 요약. rows: 5분 간격, move: 좌표의 속도 [m/s] */
export function summary(rows, move) {
  const at = t => rows.find(r => r.t === t), mean = (k, a) => { const v = rows.filter(r => r.t > a && r.t <= 18000).map(r => r[k]); return v.length && v.every(Number.isFinite) ? v.reduce((x, y) => x + y) / v.length : NaN; };
  return { w: mean('wl', 7200), rain2: at(7200)?.rain / 1e3, rain: at(18000)?.rain / 1e3, speed: (at(18000)?.front - at(7200)?.front) / 10800 + move, C: mean('C', 7200), tilt: mean('tilt', 10800) / 1e3 };
}
/** S1: 기포 없이, 시어가 있는 기본장의 유지 */
export function still({ dU = 25, q0 = 16, tend = 3600 } = {}) {
  const s = P.make({ dU, q0 }, { bubble: false }); let K = 0; while (s.t < tend - 1e-9) { s.step(); K = Math.max(K, s.Kmax); }
  let w = 0, u = 0; for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); w = Math.max(w, Math.abs(s.w[c])); u = Math.max(u, Math.abs(s.u[c] - (P.ground(s.zc[c], dU) - dU))); }
  let th = 0, qv = 0; for (const v of s.field('th')) th = Math.max(th, Math.abs(v)); for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const c = s.id(i, k); qv = Math.max(qv, Math.abs(s.Q[s.iv][c] / s.R[c] - s.qvb[c])); }
  return { w, u, th, qv, K };
}
