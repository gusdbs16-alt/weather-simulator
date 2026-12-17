// 로스비파 검증 사례. 합격 기준은 docs/specs/02-rossby-wave.md
import { Sphere, A, OMEGA } from '../web/core/sphere.js';
import model, { addWave, mountain, phaseSpeed, DAY, DEG, NU4 } from '../web/sims/rossby-wave/model.js';
const def = Object.fromEntries(model.params.map(q => [q.key, q.def]));
const spec = s => [...s.z[0], ...s.z[1]].map((v, i) => v - (i < s.nc ? s.zb[0][i] : 0)); // 배정밀도 계수(기본류 제외)
export const l2 = (a, b) => { let n = 0, d = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - b[i]) ** 2; d += b[i] ** 2; } return Math.sqrt(n / d); };
const run = (s, days) => { const N = Math.round(days * DAY / s.cfg.dt); for (let i = 0; i < N; i++) s.step(); return s; };
/** 계수의 위상 이동 [°]. 이론값에 가까운 쪽으로 2π/m을 맞춘다 */
const moved = (s0, s, m, n, guess) => { const q = s.id(m, n), ph = z => -Math.atan2(z[1][q], z[0][q]) / m, w = 2 * Math.PI / m; let d = ph(s.z) - ph(s0); d += w * Math.round((guess - d) / w); return d * DEG; };
/** 단일 파동: 이동 속도와 ζ 장 전체 */
export function free(o = {}, days = 10) {
  const p = { ...def, ...o }, n = p.m + p.l, s = model.make(p), z0 = s.z.map(x => x.slice()), c = phaseSpeed(p), T = days * DAY; run(s, days);
  const e = model.make({ ...p, amp: 0 }); addWave(e, p.m, n, p.amp, -p.m * c * T); const d = moved(z0, s, p.m, n, c * T); // 동쪽 이동 = 위상 감소
  return { c: d / days, cth: c * DAY * DEG, moved: d, err: l2(spec(s), spec(e)) };
}
/** 같은 차수 n=6의 큰 진폭 혼합 */
export function mixed(days = 5) {
  const p = { m: 1, l: 5, U: 20, spin: 1 }, c = phaseSpeed(p), mk = t => { const s = new Sphere({ U: 20 }); for (const [m, a, f] of [[1, 18, 0.3], [3, 22, 1.1], [5, 20, 2.0]]) addWave(s, m, 6, a, f - m * c * t); return s; };
  const s = mk(0), wind = s.health().wind; run(s, days); return { wind, err: l2(spec(s), spec(mk(days * DAY))) };
}
/** 재현되는 무작위 흐름 */
export function random(nmax = 10, peak = 30, o = {}) {
  let r = 12345; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, s = new Sphere({ U: 20, ...o }), b = new Sphere({ U: 0 });
  for (let n = 2; n <= nmax; n++) for (let m = 0; m <= n; m++) { const q = s.id(m, n), a = rnd() - 0.5, c = m ? rnd() - 0.5 : 0; b.z[0][q] = a * n; b.z[1][q] = c * n; } b.dirty = true;
  const f = peak / b.health().wind; for (const c of [0, 1]) for (let q = 0; q < s.nc; q++) s.z[c][q] += f * b.z[c][q]; s.dirty = true; return s;
}
export function conserve(days = 5) { const s = random(), a = s.totals(); run(s, days); const b = s.totals(); return { energy: Math.abs(b.energy / a.energy - 1), enstrophy: Math.abs(b.enstrophy / a.enstrophy - 1), am: Math.abs(b.am / a.am - 1) }; }
export function order() { const go = dt => spec(run(random(10, 30, { dt }), 1)), r = go(225), a = l2(go(3600), r), b = l2(go(1800), r); return { a, b, order: Math.log2(a / b) }; }
/** Python에 넘길 상태와 이 모델의 답 */
export function exchange() {
  const s = random(); s.setMountain(mountain(2000)); const out = [0, 1].map(() => new Float64Array(s.nc)); s.fresh(); const zeta = Float64Array.from(s.gz); s.tend(s.z, out); const g = new Float64Array(zeta.length), h = g.slice(); s.synth(out, out, g, h, false, false);
  const L = new Sphere({ U: 20, r: 1 / (10 * DAY), nu: NU4 }); L.setMountain(mountain(10)); run(L, 60);
  return { q: { lat: [...s.lat], tend_zeta: [...zeta], tend_h: 2000, lin_h: 10, lin_U: 20, lin_r: L.r, lin_nu: L.nu }, tend: g, psi: L.field('psi') };
}
/** 큰 산맥의 해상도 시험: T85 결과를 T42 계수로 잘라 비교 */
export function resolution() {
  const p = { ...def, amp: 0, h: 2000 }, a = run(model.make(p), 15), b = run(model.make(p, 85), 15); let n = 0, d = 0;
  for (let m = 0; m <= 42; m++) for (let k = Math.max(m, 1); k <= 42; k++) { const i = a.id(m, k), j = b.id(m, k), w = (m ? 2 : 1) / (k * (k + 1)) ** 2; for (const c of [0, 1]) { const base = a.zb[c][i]; n += w * (a.z[c][i] - b.z[c][j]) ** 2; d += w * (b.z[c][j] - base) ** 2; } } return Math.sqrt(n / d);
}
export { A, OMEGA };
