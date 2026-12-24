// 실제 해안선의 엘니뇨 검증 사례. 명세 docs/specs/09b-enso-coast.md의 C1~C17
import { Coupled, basin, box } from '../web/sims/enso/coupled.js';
import { P, DAY, YEAR, NX, I0, RE, BETA, hermite } from '../web/sims/enso/physics.js';
import { rhythm } from './enso.mjs';
const G1 = P.c * P.c / P.H, to = (s, t) => { while (s.t < t - 1) s.step(); }, free = o => new Coupled({ map: box(), r: 0, atm: 'stat', ...o });
const proj = (s, m) => { const { nx, ny, yc, dy, h, u } = s, o = new Float64Array(nx); for (let j = 0; j < ny; j++) { const y = hermite(Math.max(m + 1, 2), yc[j] / RE)[m] * dy[j] / RE; for (let i = 0; i < nx; i++) { const p = j * nx + i, w = i ? p - 1 : p - 1 + nx; o[i] += y * (G1 * h[p] / P.c ** 2 + 0.5 * (u[p] + u[w]) / P.c); } } return o; };
/** 파속을 놓는다. m = 0 켈빈파, 1 첫째 로스비파. x0, W [m]: 서쪽 벽에서 잰 중심과 e-배 반폭 */
export function pulse(s, m, x0, W) {
  const { nx, ny, yc, yf, X, xf, h, u, v, mu, mv, sea } = s, g = x => Math.exp(-(((x * P.L - x0) / W) ** 2)), dg = x => -2 * (x * P.L - x0) / W ** 2 * g(x);
  for (let j = 0; j < ny; j++) { const a = hermite(3, yc[j] / RE), b = hermite(3, yf[j] / RE), H = m ? 0.5 * (a[2] + Math.SQRT2 * a[0]) : 0.5 * a[0], U = m ? 0.5 * (a[2] - Math.SQRT2 * a[0]) : 0.5 * a[0]; for (let i = 0; i < nx; i++) { const p = j * nx + i; if (sea[p]) h[p] = H * P.H * g(X[i]); if (mu[p]) u[p] = U * P.c * g(xf[i]); if (m && mv[p]) v[p] = 2 / 3 * P.c * RE * dg(X[i]) * b[1]; } }
}
const cen = (s, q) => { let a = 0, b = 0; q.forEach((v, i) => { a += v * v * s.X[i] * P.L; b += v * v; }); return a / b; }, sum = q => q.reduce((a, b) => a + b);
/** C1, C2: 파속(제곱)의 무게중심 속도 [m/s] */
export function speed(m, at, W, days) { const s = free(), k = m ? 2 : 0; pulse(s, m, at * P.L, W); const a = cen(s, proj(s, k)); to(s, days * DAY); return (cen(s, proj(s, k)) - a) / s.t; }
/** C3: 반사된 파의 적분 / 들어온 파의 적분 (재는 구간의 평균) */
export function reflect(side) { const s = free(), e = side === 'east', [a, b] = e ? [45, 60] : [65, 80]; pulse(s, e ? 0 : 1, e ? P.L - 4.5e6 : 2.5e6, e ? 1.5e6 : 8e5); const i0 = sum(proj(s, e ? 0 : 2)); to(s, a * DAY); let r = [], n = 0; while (s.t < b * DAY - 1) { s.step(); if (++n % 12 === 0) r.push(sum(proj(s, e ? 2 : 0)) / i0); } return { mean: sum(r) / r.length, lo: Math.min(...r), hi: Math.max(...r) }; }
/** C4: 일정한 바람(중심 0.03 N/m²)을 30년 준 뒤의 적도 h */
export function steady(years = 30) { const s = new Coupled({ map: box(), atm: 'stat', steady: 0.03 }); to(s, years * YEAR); return { x: [...s.X.slice(I0, I0 + NX)], h: [...s.heq().slice(I0, I0 + NX)] }; }
export function series(o, years, from = 0, init) { const s = new Coupled(o), t = [], y = [], every = Math.round(5 * DAY / s.q.dt); init?.(s); let hm = 0; for (let i = 1; s.t < years * YEAR - 1; i++) { s.step(); if (i % every === 0) { hm = Math.max(hm, ...s.heq().map(Math.abs)); if (s.t >= from * YEAR) { t.push(s.t / YEAR); y.push(s.TE()); } } } return { t, y, hm, s }; }
/** C5, C17: 작은 진폭의 성장률과 주기 */
export function linear(o, from = 15, years = 40, init) { const q = series({ tb: 1e-18, ...o }, years, from, init), r = rhythm(q.t, q.y); return { ...r, hm: q.hm }; }
/** C6: 이어진 바다마다 |Σh·넓이| / Σ|h|·넓이의 최댓값 */
export function volume(days = 365) {
  const s = new Coupled({ mu: P.muG, tb: 0.03, r: 0, sponge: false }); to(s, days * DAY); const { nx, N, mu, mv, sea, h, dy } = s, lab = new Int32Array(N).fill(-1); let worst = 0, n = 0;
  for (let p0 = 0; p0 < N; p0++) if (sea[p0] && lab[p0] < 0) { const st = [p0]; lab[p0] = n++; let a = 0, b = 0; while (st.length) { const p = st.pop(), i = p % nx, e = i === nx - 1 ? p + 1 - nx : p + 1, w = i ? p - 1 : p - 1 + nx, A = dy[Math.floor(p / nx)]; a += h[p] * A; b += Math.abs(h[p]) * A; for (const [c, open] of [[e, mu[p]], [w, mu[w]], [p + nx, mv[p]], [p - nx, p >= nx && mv[p - nx]]]) if (open && lab[c] < 0) { lab[c] = n; st.push(c); } } worst = Math.max(worst, b ? Math.abs(a) / b : Math.abs(a)); }
  return { worst, basins: n };
}
/** C7: 바람 60일 뒤 1년 동안 에너지의 10일 평균이 60~70일 평균에서 벗어난 최댓값 */
export function energy(o = {}) { const s = new Coupled({ mu: 0, tb: 0.03, r: 0, sponge: false, ay: 0, ax: 0, ...o }); to(s, 60 * DAY); const e = []; for (let k = 0; k < 37; k++) { let a = 0; const n = Math.round(10 * DAY / s.q.dt); for (let i = 0; i < n; i++) { s.step(); a += s.energy() / n; } e.push(a); } return { drift: Math.max(...e.map(v => Math.abs(v / e[0] - 1))), last: e.at(-1) / e[0] - 1 }; }
/** C16: 난수 속도에 대한 코리올리의 일 */
export function coriolis() {
  const s = new Coupled({ mu: 0, r: 0, sponge: false, ay: 0, ax: 0 }), { N, nx, mu, mv, dy, dn } = s, R = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647 - .5; })(), u = new Float64Array(N), v = new Float64Array(N); for (let p = 0; p < N; p++) { u[p] = mu[p] * R(); v[p] = mv[p] * R(); }
  // 한 단계에서 u 식은 첫 단계(순서 u→v), v 식은 둘째 단계(순서 v→u)로 앞 단계의 속도만 보게 하여 따로 잰다
  const one = k => { s.k = k; s.u.set(u); s.v.set(v); s.h.fill(0); s.step(); return k % 2 === 0 ? s.u.map((x, p) => (x - u[p]) / s.q.dt) : s.v.map((x, p) => (x - v[p]) / s.q.dt); }, cu = one(0), cv = one(1); let a = 0, b = 0; for (let p = 0; p < N; p++) { const j = Math.floor(p / nx), x = u[p] * cu[p] * dy[j], y = v[p] * cv[p] * dn[j]; a += x + y; b += Math.abs(x) + Math.abs(y); } return Math.abs(a) / b;
}
/** C13: 바다와 강제를 동쪽으로 137칸 옮긴 1년 */
export function shifted(n = 137, days = 365) { const a = new Coupled({ mu: P.muG, tb: 0.03 }), b = new Coupled({ mu: P.muG, tb: 0.03, shift: n }); to(a, days * DAY); to(b, days * DAY); let d = 0, m = 0; for (const k of ['u', 'v', 'h', 'T']) { let dd = 0, mm = 0; for (let p = 0; p < a.N; p++) { const j = Math.floor(p / a.nx), i = p - j * a.nx, w = a[k][p]; dd = Math.max(dd, Math.abs(w - b[k][j * a.nx + (i + n) % a.nx])); mm = Math.max(mm, Math.abs(w)); } d = Math.max(d, dd / mm); m = mm; } return d; }
export { basin, box, Coupled, G1, BETA };
