// 열기포 검증 사례. 명세 docs/specs/07-thermal.md. tests/thermal.test.mjs와 verify/thermal.mjs가 함께 쓴다
import { make, center, scale } from '../web/sims/thermal/physics.js';
const DEF = { dT: 2, a: 250, G: 0 };
const wmax = s => { let m = 0; for (let k = 0; k <= s.nz; k++) for (let i = 0; i < s.nx; i++) m = Math.max(m, s.w[s.id(i, k)]); return m; };
export const state = s => ({ t: s.t, wmax: wmax(s), rise: center(s) - s.zc0, thmax: s.minmax('th')[1] });
/** 정해진 시각의 w 최대, 상승량, θ′ 최대 */
export function run(p, times, opt) { const q = { ...DEF, ...p }, s = make(q, opt), out = []; for (const t of times) { while (s.t < t - 1e-6) s.step(); out.push(state(s)); } return { s, out }; }
export const rest = (G, t = 600) => { const { s } = run({ dT: 0, G }, [t]); return Math.max(...[s.u, s.w].map(q => q.reduce((m, v) => Math.max(m, Math.abs(v)), 0))); };
export function conserve(t = 600) { const s = make(DEF), a = s.totals(); while (s.t < t - 1e-6) s.step(); const b = s.totals(); return { mass: Math.abs(b.mass / a.mass - 1), theta: Math.abs(b.theta / a.theta - 1) }; }
/** Δθ 0.5 → 2 K, K 5 → 10 m²/s: 무차원 시각 t·V/a가 같을 때의 무차원 상승량과 w */
export function similar(ts = [2, 4, 6, 8]) {
  return [[0.5, 5], [2, 10]].map(([dT, K]) => { const p = { ...DEF, dT }, V = scale(p); return run(p, ts.map(t => Math.round(t * p.a / V / 0.25) * 0.25), { K }).out.map(o => ({ w: o.wmax / V, z: o.rise / p.a })); });
}
/** 안정층에서 상승 고도의 최댓값 [m]과 그 시각 */
export function highest(G, t = 1200) { const s = make({ ...DEF, G }); let z = 0, at = 0; while (s.t < t - 1e-6) { s.step(); const c = center(s); if (c > z) { z = c; at = s.t; } } return { z, at, z0: s.zc0, cap: 1.5 * DEF.a + 2 * DEF.dT / G * 1000 }; }
