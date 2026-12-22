// 엘니뇨·라니냐 검증 사례. 명세 docs/specs/09-enso.md. tests/enso.test.mjs와 verify/enso.mjs가 함께 쓴다
import { Enso, P, DAY, YEAR } from '../web/sims/enso/physics.js';
const free = o => new Enso({ r: 0, ...o }), to = (s, t) => { while (s.t < t - 1) s.step(); };
/** 폭 1,000 km의 파속을 x = at·L에 놓는다 (켈빈파 m = 0, 로스비파 m = 1, 2, …) */
const pulse = (s, m, at) => s.s[m].set(s.X.map(x => Math.exp(-(((x - at) * P.L / 1e6) ** 2))));
const center = (s, m) => { let a = 0, b = 0; s.s[m].forEach((v, i) => { a += v * s.xc[i]; b += v; }); return a / b; };
/** 파속 중심의 이동 속도 [m/s] */
export function speed(m, at, days) { const s = free(); pulse(s, m, at); const a = center(s, m); to(s, days * DAY); return (center(s, m) - a) / s.t; }
/** 벽에서 반사된 파의 최댓값 / 들어온 파의 최댓값. 들어온 파가 벽에 닿는 동안의 시간 적분으로 비교한다 */
export function reflect(side) {
  const s = free(), [inn, out, at] = side === 'east' ? [0, 1, 0.75] : [1, 0, 0.25]; pulse(s, inn, at); const probe = side === 'east' ? s.nx - 1 : 0; let a = 0, b = 0;
  const T = side === 'east' ? 60 * DAY : 130 * DAY; while (s.t < T) { s.step(); a = Math.max(a, s.s[inn][probe]); b = Math.max(b, s.s[out][probe]); } return b / a;
}
/** 일정한 바람(중심 0.03 N/m²)을 30년 준 뒤의 적도 수온약층 [m] */
export function steady(years = 30) { const s = new Enso({ steady: 0.03 }); to(s, years * YEAR); return { x: [...s.X], h: [...s.heq()] }; }
/** T_E 시계열의 극값으로 구한 주기 [년]과 성장률 [1/년] */
export function rhythm(t, y) {
  const e = []; for (let i = 1; i < y.length - 1; i++) if ((y[i] - y[i - 1]) * (y[i + 1] - y[i]) < 0) { const d = y[i - 1] - 2 * y[i] + y[i + 1], a = 0.5 * (y[i - 1] - y[i + 1]) / d; e.push([t[i] + a * (t[i + 1] - t[i]), Math.abs(y[i] - 0.25 * (y[i - 1] - y[i + 1]) * a)]); }
  const A = e.at(-1), B = e[0], n = e.length - 1; return { n, period: 2 * (A[0] - B[0]) / n, growth: Math.log(A[1] / B[1]) / (A[0] - B[0]), amp: A[1] };
}
export function series(o, years, from = 0) { const s = new Enso(o), t = [], y = [], every = Math.round(5 * DAY / s.q.dt); let hm = 0; for (let i = 1; s.t < years * YEAR - 1; i++) { s.step(); if (s.t >= from * YEAR && i % every === 0) { t.push(s.t / YEAR); y.push(s.TE()); hm = Math.max(hm, ...s.heq().map(Math.abs)); } } return { t, y, hm, s }; }
/** 작은 진폭의 성장률과 주기. 빠르게 사라지는 다른 모드가 없어진 뒤 잰다. 끝까지 |h| ≤ 0.01h*가 되도록 시작 크기를 정한다 */
export function linear(mu, atm = 'stat', from = 15, years = 40) { const tiny = 1e-18, q = series({ atm, mu, tb: tiny }, years, from), r = rhythm(q.t, q.y); return { ...r, hm: q.hm }; }
/** 유한 진폭 진동 (60년 가운데 마지막 20년) */
export function cycle(o = {}) { const atm = o.atm || 'stat', q = series({ atm, mu: atm === 'gill' ? P.muG : P.muS, tb: 0.03, ...o }, 60, 40), r = rhythm(q.t, q.y); return { ...r, hm: q.hm }; }
export function mirror(atm = 'stat') { const mu = atm === 'gill' ? P.muG : P.muS, a = series({ atm, mu, tb: 0.03 }, 20), b = series({ atm, mu, tb: -0.03 }, 20); return Math.max(...a.y.map((v, i) => Math.abs(v + b.y[i]))) / Math.max(...a.y.map(Math.abs)); }
/** G1: 시험 가열 (cos², 1 K 일정)에 대한 Gill 정상해의 화면 값 u′, v′, ε_a p′ + F_aD₀ (배정밀도, [가열][값][줄 × 칸]) */
export function gill() {
  const s = new Enso({ atm: 'gill' }), L = P.L, out = [];
  for (const T of [s.xc.map(x => Math.abs(x - 0.7 * L) < 0.3 * L ? Math.cos(Math.PI * (x - 0.7 * L) / (0.6 * L)) ** 2 : 0), s.xc.map(() => 1)]) {
    s.solveGill(T); out.push(['u', 'v', 'c'].map(w => { const a = []; for (let j = 0; j < s.yc.length; j++) for (let c = 0; c < s.na; c++) a.push(s.gillAt(w, c, j)); return a; }));
  }
  return { f: out, ga: [...s.ga], gb: [...s.gb] };
}
/** G7: T = 1 K 일정 가열에서 모든 줄의 동서 이웃 칸 차이 최댓값 ÷ 화면 전체 최대 크기 (하층 수렴 c, v′). 동서는 주기 */
export function seam(o = {}) {
  const s = new Enso({ atm: 'gill', ...o }), out = {}; s.solveGill(s.xc.map(() => 1));
  for (const w of ['c', 'v']) { let d = 0, m = 0; for (let j = 0; j < s.yc.length; j++) for (let c = 0; c < s.na; c++) { const v = s.gillAt(w, c, j); d = Math.max(d, Math.abs(s.gillAt(w, (c + 1) % s.na, j) - v)); m = Math.max(m, Math.abs(v)); } out[w] = d / m; }
  let sum = 0; for (const v of s.Fa) sum += v; return { ...out, sum, ocean: s.nx };
}
/** G6(b): 기본 실험 4년의 h(x, y)를 N = 30과 45로 계산해 |y| ≤ 3,000 km에서 비교한 상대 L2 차이 */
export function truncation() {
  const run = N => { const s = new Enso({ atm: 'gill', mu: P.muG, tb: 0.03, N }); to(s, 4 * YEAR); return { h: s.field('h'), s }; }, a = run(30), b = run(45), { na, yc } = a.s; let d = 0, n = 0;
  for (let j = 0; j < yc.length; j++) if (Math.abs(yc[j]) <= 3e6) for (let c = 0; c < na; c++) { const p = j * na + c, x = a.h[p], y = b.h[p]; if (x === x) { d += (x - y) ** 2; n += y * y; } }
  return Math.sqrt(d / n);
}
