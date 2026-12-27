// 실제 해안선의 엘니뇨 검증 사례. 명세 docs/specs/09b-enso-coast.md의 C1~C17
import { Coupled, basin, box, MUS, MUG } from '../web/sims/enso/coupled.js';
import { EnsoMap } from '../web/sims/enso/display.js';
import * as BASIN from '../web/sims/enso/basin.js';
import { P, DAY, YEAR, NX, I0, RE, BETA, hermite } from '../web/sims/enso/physics.js';
/** T_E 시계열의 극값으로 구한 주기 [년]과 성장률 [1/년] */
export function rhythm(t, y) {
  const e = []; for (let i = 1; i < y.length - 1; i++) if ((y[i] - y[i - 1]) * (y[i + 1] - y[i]) < 0) { const d = y[i - 1] - 2 * y[i] + y[i + 1], a = 0.5 * (y[i - 1] - y[i + 1]) / d; e.push([t[i] + a * (t[i + 1] - t[i]), Math.abs(y[i] - 0.25 * (y[i - 1] - y[i + 1]) * a)]); }
  const A = e.at(-1), B = e[0], n = e.length - 1; return { n, period: 2 * (A[0] - B[0]) / n, growth: Math.log(A[1] / B[1]) / (A[0] - B[0]), amp: A[1] };
}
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
/** C15: 난수 상태와 웹 솔버의 연속 두 단계 (verify/enso_coast.py와 견준다). 입력과 결과 */
export function twoSteps(B = BASIN) {
  const s = new Coupled({ mu: P.muG, tb: 0.03 }), R = (() => { let a = 11; return () => (a = (a * 16807) % 2147483647) / 2147483647 - .5; })(), { N, sea, mu, mv } = s; for (let p = 0; p < N; p++) { const r = [R(), R(), R(), R()]; if (mu[p]) s.u[p] = r[0]; if (mv[p]) s.v[p] = r[1]; if (sea[p]) { s.h[p] = 60 * r[2]; if (s.pac[p]) s.T[p] = 4 * r[3]; } }
  const q = { dy: [...B.dy], sea: B.sea, cu: B.cu, cv: B.cv, mu: P.muG, tb: 0.03, u: [...s.u], v: [...s.v], h: [...s.h], T: [...s.T] }; s.step(); s.step(); return { q, out: { u: s.u, v: s.v, h: s.h, T: s.T, pac: s.pac.reduce((a, b) => a + b) } };
}
const day4 = (o, years = 4) => { const s = new Coupled({ tb: 0.03, ...o }); to(s, years * YEAR); return s; }, TROP = 20 * Math.PI / 180 * 6.371e6;
/** 유한 진폭 진동: 60년 가운데 마지막 20년의 주기와 진폭 */
export function cycle(o) { const { n, half, ...q } = o, r = series({ tb: 0.03, ...q, ...(n ? { map: basin(n) } : {}), ...(half ? { dt: 3600 } : {}) }, 60, 40); return { ...rhythm(r.t, r.y), hm: r.hm }; }
/** 기본 실험 4년의 h를 기준 격자의 칸으로 평균한 값 (C8, C9) */
export function snap(o) { const { n = 1, half, ...q } = o, s = day4({ ...q, map: basin(n), ...(half ? { dt: 3600 } : {}) }), nx = s.nx / n, h = new Array(nx * s.ny / n).fill(0); for (let p = 0; p < s.N; p++) { const j = Math.floor(p / s.nx); h[Math.floor(j / n) * nx + Math.floor((p - j * s.nx) / n)] += s.h[p] / n ** 2; } return h; }
/** 두 h의 상대 L2 차이. 위도 20° 안과 밖(감쇠층 앞까지) */
export function gap(a, b) { const s = new Coupled(), f = [[0, 0], [0, 0]]; for (let p = 0; p < s.N; p++) if (s.sea[p]) { const j = Math.floor(p / s.nx), y = Math.abs(s.yc[j]); if (y > 4.45e6) continue; const q = f[y <= TROP ? 0 : 1]; q[0] += (a[p] - b[p]) ** 2 * s.dy[j]; q[1] += b[p] ** 2 * s.dy[j]; } return f.map(([d, n]) => Math.sqrt(d / n)); }
/** C10, C11: 기본 실험 4년의 화면 값과 두 세로선(123.3°E, 80.1°W)의 칸 차이 */
export function picture(o, years = 4) {
  const s = day4(o, years); s.wind(); const { nx, N, sea, pac, h, T, u, v, sx, s2, sv, w0, w2, wv, yc, X } = s, W = 40 * Math.PI / 180 * 6.371e6, tx = (i, j) => sx[i] * w0[j] + s2[i] * w2[j]; let bad = 0, sees = 0;
  for (let p = 0; p < N; p++) if (sea[p]) { const j = Math.floor(p / nx), i = p - j * nx, w = i ? p - 1 : p - 1 + nx; if (Math.abs(yc[j]) > W) continue; sees++; if (![h[p], T[p], (u[p] + u[w]) / 2, (v[p] + (j ? v[p - nx] : 0)) / 2, tx(i, j), sv[i] * wv[j]].every(Number.isFinite)) bad++; }
  const lon = i => (i + 0.5) * 0.9, lat = j => yc[j] / 6.371e6 * 180 / Math.PI; let out = 0; for (let p = 0; p < N; p++) if (pac[p]) { const j = Math.floor(p / nx), i = p - j * nx, x = lon(i), y = lat(j); if (x < 123.3 || (y < -8.5 && x < 147) || (y > 9.5 && x > 278) || (y > 18.5 && x > 262)) out++; } // 인도양, 카리브해, 멕시코만
  const jump = (f, i) => { let m = 0, n = 0; for (let j = 0; j < s.ny; j++) { if (Math.abs(yc[j]) > W) continue; const o = j * nx; let ok = true; for (let k = i - 1; k <= i + 2; k++) ok &&= sea[o + k] === 1; if (ok) { n++; m = Math.max(m, Math.abs(f(i + 1, j) - f(i, j))); } } return { m, n }; };
  const seams = []; for (const [name, i] of [['123.3°E', I0 - 1], ['80.1°W', I0 + NX - 1]]) for (const [k, f] of [['h', (i, j) => h[j * nx + i]], ['τ_x', tx]]) { const a = jump(f, i), b = []; for (let d = -5; d <= 5; d++) if (d) b.push(jump(f, i + d)); seams.push({ name, k, n: a.n, near: b.map(v => v.n), ratio: a.m / Math.max(...b.map(v => v.m)) }); }
  return { sees, bad, out, seams };
}
/** C12: 초기 바람의 부호 */
export function mirror(o) { const a = series({ tb: 0.03, ...o }, 20), b = series({ tb: -0.03, ...o }, 20); return Math.max(...a.y.map((v, i) => Math.abs(v + b.y[i]))) / Math.max(...a.y.map(Math.abs)); }
/** C14: 늘어나는 Δy. 태평양 1 K 일정 가열의 Gill 바람을 4년 준 h를 모든 줄 50 km인 격자와 견준다 */
export function stretched() {
  const run = map => { const s = new Coupled({ map, atm: 'gill', mu: P.muG }); while (s.t < 4 * YEAR - 1) { for (let i = 0; i < NX; i++) s.Tl[I0 + i] = 1; s.step(); } return s; }, a = run(box()), b = run(box(new Float64Array(200).fill(5e4))), f = [[0, 0], [0, 0]];
  for (let j = 0; j < a.ny; j++) { const y = Math.abs(a.yc[j]), n = a.yf[j], z = n - a.dy[j]; if (Math.max(Math.abs(n), Math.abs(z)) > 4.45e6 + a.dy[j]) continue; for (let i = I0; i < I0 + NX; i++) { let r = 0; for (let k = Math.max(0, Math.floor((z + 5e6) / 5e4)); k < 200; k++) { const lo = -5e6 + k * 5e4, c = Math.min(n, lo + 5e4) - Math.max(z, lo); if (lo > n) break; if (c > 0) r += c * b.h[k * a.nx + i] / a.dy[j]; } const q = f[y <= 1.5e6 ? 0 : 1]; if (y > 4.45e6) continue; q[0] += (a.h[j * a.nx + i] - r) ** 2 * a.dy[j]; q[1] += r * r * a.dy[j]; } }
  return f.map(([d, n]) => Math.sqrt(d / n));
}
/** C17: 난수 h, T로 시작한 작은 진폭 */
export function seeded(o, seed) { let a = seed * 7919; const R = () => (a = (a * 16807) % 2147483647) / 2147483647 - .5; return linear({ tb: 0, ...o }, 20, 40, s => { for (let p = 0; p < s.N; p++) { const x = R(), y = R(); if (s.pac[p]) { s.h[p] = 1e-6 * x; s.T[p] = 1e-7 * y; } } }); }
/** 기준 결합 세기: 40년 적분의 20년 이후 성장률이 +0.30/년이 되는 μ (할선법, 성장률 ±0.0005/년까지) */
export function calibrate(atm) { const f = mu => { const r = linear({ atm, mu }, 20, 40); log.push({ mu, ...r }); return r.growth - 0.3; }, log = []; let a = atm === 'gill' ? P.muG : P.muS, b = 1.1 * a, fa = f(a), fb = f(b); for (let k = 0; k < 8 && Math.abs(fb) > 5e-4; k++) { const c = b - fb * (b - a) / (fb - fa); a = b; fa = fb; b = Math.max(0.5 * a, Math.min(1.5 * a, c)); fb = f(b); } return { mu: b, log }; }
/** C5: 구성 R의 결합 모드 */
export const linear_box = (atm, mu) => linear({ map: box(), atm, mu });
export const base = atm => atm === 'gill' ? MUG : MUS;
export const tropics = (o, s = 1) => linear({ ...o, mu: s * base(o.atm) }, 20, 40);
/** G1, G7: 시험 가열(cos², 1 K 일정)에 대한 화면 식의 u′, v′, 하층 수렴 (09의 400칸 × 179줄)과, 1 K 일정 가열에서 동서 이웃 칸 차이의 최댓값 / 최대 크기 */
export function gill() {
  const s = new EnsoMap({ mu: 1 }), L = P.L, yc = Array.from({ length: 179 }, (_, j) => -4.45e6 + j * 5e4), f = [], X = i => (i + 0.5) / NX; let seam;
  for (const T of [i => Math.abs(X(i) - 0.7) < 0.3 ? Math.cos(Math.PI * (X(i) - 0.7) / 0.6) ** 2 : 0, () => 1]) {
    s.Tt.fill(0); for (let i = 0; i < NX; i++) s.Tt[I0 + i] = T(i); s.solveGill(); f.push(['u', 'v', 'c'].map(w => yc.flatMap(y => Array.from({ length: s.nx }, (_, c) => s.gillAt(w, c, y)))));
    seam = Object.fromEntries([['v', 1], ['c', 2]].map(([w, k]) => { const a = f.at(-1)[k]; let d = 0, m = 0; a.forEach((v, p) => { const e = p % s.nx === s.nx - 1 ? p + 1 - s.nx : p + 1; d = Math.max(d, Math.abs(a[e] - v)); m = Math.max(m, Math.abs(v)); }); return [w, d / m]; }));
  }
  return { f, seam };
}
