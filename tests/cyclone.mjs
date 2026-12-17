// 온대저기압(두 층 준지균) 검증 사례. 합격 기준은 docs/specs/03-cyclone.md
import { TwoLayer } from '../web/core/qg.js';
import model, { seedWave, tilt, DAY } from '../web/sims/cyclone/model.js';
export const def = Object.fromEntries(model.params.map(q => [q.key, q.def]));
export const l2 = (a, b) => { let n = 0, d = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - b[i]) ** 2; d += b[i] ** 2; } return Math.sqrt(n / d); };
const run = (s, days) => { const N = Math.round(days * DAY / s.cfg.dt); for (let i = 0; i < N; i++) s.step(); return s; };
export const LAM = [6e6, 4e6, 3e6, 2.4e6, 2e6];
/** Python에 물을 균일 시어 사례들 */
export const shearCases = () => [...LAM.slice(0, 4).map(L => ({ L, beta: 0, r: 0 })), ...LAM.map(L => ({ L, r: 1 / (5 * DAY) })), { L: 2e6, beta: 0, r: 0 }].map(c => { const s = new TwoLayer({ n: 32, dU: 30, Lj: Infinity, r: c.r, beta: c.beta }); return { L: c.L, k: 2 * Math.PI / c.L, dU: 30, beta: s.beta, F: s.F, r: c.r }; });
const amp = (s, m, j = 0) => { s.fresh(); const q = j * s.n + m; return [Math.hypot(s.ps[2][q], s.ps[3][q]), Math.atan2(s.ps[3][q], s.ps[2][q])]; };
const speed = (a, b, k, t, guess) => { let d = a[1] - b[1]; d += 2 * Math.PI * Math.round((k * guess * t - d) / (2 * Math.PI)); return d / k / t; };
/** 고유벡터 v1 = ψ₁/ψ₂로 시작한 아주 작은 파동의 성장률과 속도. 확산은 화면과 같게 둔다 */
export function shear(c, e, days = 5) {
  const s = new TwoLayer({ n: 128, dU: c.dU, Lj: Infinity, r: c.r, beta: c.beta }), A = 1e-3 * 9.81 / s.f0, f = (re, im) => Float64Array.from({ length: s.C }, (_, p) => { const x = c.k * s.xc[p % s.n]; return A * (re * Math.cos(x) - im * Math.sin(x)); });
  s.setPsi(f(...e.v1), f(1, 0)); const m = Math.round(s.Lx / c.L), a = amp(s, m); run(s, days); const b = amp(s, m), t = days * DAY; return { sigma: Math.log(b[0] / a[0]) / t, c: speed(a, b, c.k, t, e.c), ratio: b[0] / a[0] };
}
export const jetCase = () => { const s = model.make(def); return { Ly: s.Ly, Lj: s.Lj, dU: def.dU, F: s.F, beta: s.beta, r: s.r, k: 2 * Math.PI / 4e6 }; };
export function jet(c, e, days = 4) {
  const s = model.make(def), A = 1e-3 * 9.81 / s.f0, n = s.n, g = l => { const o = new Float64Array(s.C), q = Math.hypot(e.re[n + n / 2], e.im[n + n / 2]); for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p++) { const x = c.k * s.xc[i]; o[p] = A / q * (e.re[l * n + j] * Math.cos(x) - e.im[l * n + j] * Math.sin(x)); } return o; };
  s.setPsi(g(0), g(1)); const mid = () => { s.fresh(); let x = 0, y = 0; for (let j = 0; j < n; j++) { const a = s.ky[j] * s.Ly / 2, q = j * n + 3; x += s.ps[2][q] * Math.cos(a) - s.ps[3][q] * Math.sin(a); y += s.ps[2][q] * Math.sin(a) + s.ps[3][q] * Math.cos(a); } return [Math.hypot(x, y), Math.atan2(y, x)]; };
  const a = mid(); run(s, days); const b = mid(), t = days * DAY; return { sigma: Math.log(b[0] / a[0]) / t, c: speed(a, b, c.k, t, e.c), tilt: tilt(s, 3) };
}
export function random(o = {}) {
  let r = 4242; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, s = new TwoLayer({ dU: 0, beta: 0, r: 0, nuHours: 0, ...o }), { n } = s, f = [0, 1].map(() => new Float64Array(s.C)), M = [];
  for (let a = -6; a <= 6; a++) for (let b = 0; b <= 6; b++) { const h = Math.hypot(a, b); if (h >= 2 && h <= 6 && (b || a > 0)) for (const l of [0, 1]) M.push([a, b, l, rnd() / h, 2 * Math.PI * rnd()]); }
  for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p++) for (const [a, b, l, w, h] of M) f[l][p] += w * Math.cos(2 * Math.PI * (a * i + b * j) / n + h);
  const t = new TwoLayer({ n, dU: 0, beta: 0 }); t.setPsi(...f); const q = 20 / t.health().wind; s.setPsi(f[0].map(v => v * q), f[1].map(v => v * q)); return s;
}
const inv = s => { const b = s.budget(), z = l => { let t = 0; for (let p = 0; p < s.C; p++) t += s.q[2 * l][p] ** 2 + s.q[2 * l + 1][p] ** 2; return t / 2; }; return [b.energy, z(0), z(1)]; };
export function conserve(days = 5) { const s = random(), a = inv(s); run(s, days); const b = inv(s); return b.map((v, i) => Math.abs(v / a[i] - 1)); }
export function order() { const go = dt => [...run(random({ dt }), 1).q[0]], r = go(150), a = l2(go(1800), r), b = l2(go(900), r); return { a, b, order: Math.log2(a / b) }; }
/** 오메가 방정식의 w와 온도 방정식(중앙 차분)의 w. 모델이 쓰는 것과 같은 파수까지만 남긴 이류로 비교한다 */
const cut = (s, x) => { const o = [0, 1, 2, 3].map(() => new Float64Array(s.C)), g = new Float64Array(s.C), h = new Float64Array(s.C); s.toSpec(Float64Array.from(x), new Float64Array(s.C), o); s.toGrid(...o, g, h); return g; };
export function omega(day = 6) {
  const s = run(model.make(def), day - 1 / 144), tau = () => { const [a, b] = s.psi(); return a.map((v, p) => v - b[p]); }, a = tau(); s.step(); const w = s.omega(), adv = cut(s, s.field('tadv')), th = 300 * s.f0 / 9.81 / (s.H / 2); s.step(); const b = tau(), c = 2 * s.f0 / (s.N ** 2 * s.H);
  return l2(w, w.map((_, p) => -c * ((b[p] - a[p]) / (2 * s.cfg.dt) - adv[p] / th)));
}
/** 8일 동안의 섭동 에너지 수지와 발달기(4일째) 부호 */
export function life() {
  const s = model.make(def), f = b => b.bc + b.bt - b.fric - b.diff, E0 = s.budget().energy; let I = 0, p = f(s.budget()), mx = 0, sign = null, b;
  for (let i = 1; i <= 8 * 144; i++) { s.step(); b = s.budget(); const q = f(b); I += 0.5 * (p + q) * s.cfg.dt; p = q; mx = Math.max(mx, b.energy); if (i === 4 * 144) { const t = s.field('tp'), v = s.field('v'); let vt = 0; for (let k = 0; k < t.length; k++) vt += v[k] * t[k] / t.length; sign = { vt, tilt: tilt(s, 3), bc: b.bc }; } }
  return { res: Math.abs(b.energy - E0 - I) / mx, sign };
}
export function resolution(day = 6) { const a = run(model.make(def), day), b = run(model.make(def, { n: 256, dt: 300, nu: a.nu }), day), A = a.field('z2'), B = b.field('z2'), c = A.map((_, p) => B[2 * Math.floor(p / 128) * 256 + 2 * (p % 128)]); return { err: l2(A, c), min: Math.min(...A) / Math.min(...B) - 1, lo: Math.min(...A) }; }
/** Python에 넘길 비선형 상태와 이 모델의 ∂q/∂t (초확산은 적분인자라 들어 있지 않다) */
export function exchange() {
  const s = run(model.make(def), 5), [p1, p2] = s.psi(), o = [0, 1, 2, 3].map(() => new Float64Array(s.C)); s.tend(s.q, o); const a = new Float64Array(s.C), b = new Float64Array(s.C); s.toGrid(...o, a, b);
  return { q: { n: s.n, Lx: s.Lx, Ly: s.Ly, Lj: s.Lj, dU: def.dU, F: s.F, beta: s.beta, r: s.r, p1: [...p1], p2: [...p2] }, t: [a, b] };
}
export { seedWave };
