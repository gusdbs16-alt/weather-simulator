// 온대저기압: 두 층 준지균 모델의 경압 불안정. 명세 docs/specs/03-cyclone.md
import { TwoLayer } from '../../core/qg.js';
export const DAY = 86400;
/** 두 층에 같은 모양의 초기 섭동. 주 파동의 하층 고도 진폭 a0 [m], 나머지 파수는 2 % */
export function seedWave(s, m, a0 = 10) {
  const { n, xc, yc, Lx, Ly, Lj } = s, ka = (Ly / (2 * Math.PI * Lj)) ** 2, c = 9.81 / s.f0, a = new Float64Array(n * n);
  for (let j = 0, p = 0; j < n; j++) { const e = Math.exp(ka * (Math.cos(2 * Math.PI * (yc[j] - Ly / 2) / Ly) - 1)); for (let i = 0; i < n; i++, p++) { let v = 0; for (let k = 1; k <= 8; k++) v += (k === m ? 1 : 0.02) * Math.cos(2 * Math.PI * k * xc[i] / Lx + 1.7 * k * k); a[p] = c * a0 * e * v; } }
  s.setPsi(a, a);
}
/** 제트 중심에서 파수 m 성분의 위상 차: 하층 기압골 경도 − 상층 기압골 경도 [파장의 도] (양수면 상층이 서쪽) */
export function tilt(s, m) {
  s.fresh(); const { n, ky, ps } = s, g = [[0, 0], [0, 0]]; for (let j = 0; j < n; j++) { const a = ky[j] * s.Ly / 2, c = Math.cos(a), d = Math.sin(a), q = j * n + m; for (const l of [0, 1]) { const x = ps[2 * l][q], y = ps[2 * l + 1][q]; g[l][0] += x * c - y * d; g[l][1] += x * d + y * c; } }
  const ph = z => -Math.atan2(z[1], z[0]) * 180 / Math.PI; return ((ph(g[1]) - ph(g[0]) + 540) % 360 + 360) % 360 - 180;
}
export default {
  id: 'cyclone', kind: 'map',
  params: [
    { key: 'dU', label: '제트의 상하층 바람 차', unit: 'm/s', sub: () => '남북 온위 경도에 비례', min: 0, max: 40, step: 1, def: 25 },
    { key: 'm', label: '초기 섭동의 파장', unit: 'km', fmt: v => `${Math.round(12000 / v).toLocaleString('en')} km`, sub: p => `동서 영역 12,000 km에 파동 ${p.m}개`, min: 2, max: 8, step: 1, def: 3 },
    { key: 'lat', label: '위도', unit: '°', fmt: v => `북위 ${v}°`, min: 35, max: 55, step: 1, def: 45 },
    { key: 'N', label: '부력 진동수 N', unit: 's⁻¹', fmt: v => `${v.toFixed(3)} s⁻¹`, min: 0.008, max: 0.02, step: 0.001, def: 0.01 },
    { key: 'Lj', label: '제트 폭', unit: 'km', sub: () => '풍속이 중심 최댓값의 약 60 %가 되는 거리', min: 700, max: 1500, step: 50, def: 900 },
    { key: 'r', label: '지표 마찰', unit: '/일', sub: p => p.r ? `하층 와도의 e-감쇠 시간 약 ${(1 / p.r).toFixed(0)}일` : '마찰 없음', min: 0, max: 0.5, step: 0.05, def: 0.2 },
  ],
  view: { x: [0, 12], z: [0, 8], unit: 1e6, wrap: 1.2e7, vec: ['u', 'v'], gap: 34, marks: true, xlabel: '동서 거리 (천 km)', zlabel: '남북 거리 (천 km)', where: (x, z) => `동쪽으로 ${(x * 1000).toFixed(0)} km, 제트 축에서 ${z >= 4 ? '북' : '남'}쪽 ${(Math.abs(z - 4) * 1000).toFixed(0)} km` },
  tMax: 10 * DAY,
  make(p, o = {}) { const s = new TwoLayer({ dU: p.dU, lat: p.lat, N: p.N, Lj: p.Lj * 1000, r: p.r / DAY, ...o }); s.Lj = p.Lj * 1000; seedWave(s, p.m); return s; },
  seed(s, p, rnd) { const y = s.Ly * (0.15 + 0.7 * rnd()); return { x: s.Lx * rnd(), z: y, tag: y < s.Ly / 2 ? 1 : 0 }; }, // 남쪽(따뜻한 쪽)에서 출발한 공기를 진하게
  diag(s, st, p) {
    const z = s.field('z2'), w = s.field('w'), b = s.budget(); let lo = 0, hi = 0, wm = 0; for (let i = 0; i < z.length; i++) { lo = Math.min(lo, z[i]); hi = Math.max(hi, z[i]); wm = Math.max(wm, w[i]); }
    return { lo, hi, w: wm * 100, bc: b.bc * DAY, bt: b.bt * DAY, fric: -b.fric * DAY, energy: b.energy, tilt: tilt(s, p.m), ro: s.rossby() };
  },
  note(s) { return `최대 로스비 수(|ζ|/f₀) ${s.rossby().toFixed(2)}`; },
  stop(s) { return s.rossby() > 1 ? '로스비 수(|ζ|/f₀)가 1을 초과하여 적분을 중단했습니다. 준지균 근사는 로스비 수가 1보다 충분히 작을 때 유효합니다.' : null; },
};
