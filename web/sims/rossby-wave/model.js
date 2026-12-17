// 로스비파: 구면 비발산 순압 와도방정식. 명세 docs/specs/02-rossby-wave.md
import { Sphere, A, OMEGA } from '../../core/sphere.js';
export const DAY = 86400, DEG = 180 / Math.PI;
export const NU4 = 1 / (12 * 3600) / (42 * 43 / A / A) ** 2;
/** 해석해: 위상 각속도 [rad/s] */
export const phaseSpeed = (p, n = p.m + p.l) => { const al = p.U / A; return al - 2 * (OMEGA * p.spin + al) / (n * (n + 1)); };
export function mountain(h0) { // 45°N, 90°E, 대원 거리 1,500 km에서 1/e
  const R = Math.PI / 180, s = Math.SQRT1_2; return (lon, lat) => { const d = A * Math.acos(Math.min(1, Math.max(-1, s * Math.sin(lat * R) + s * Math.cos(lat * R) * Math.cos((lon - 90) * R)))); return h0 * Math.exp(-((d / 1.5e6) ** 2)); };
}
/** 최대 남북 바람이 amp [m/s]인 파동 하나(m, n)를 더한다 */
export function addWave(s, m, n, amp, phase = 0) {
  const q = s.id(m, n); let pk = 0; for (let j = 0; j < s.half; j++) pk = Math.max(pk, 2 * m * Math.abs(s.P[q * s.half + j]) / A / s.cos[j]);
  const z = -n * (n + 1) / A / A * amp / pk; s.z[0][q] += z * Math.cos(phase); s.z[1][q] += z * Math.sin(phase); s.dirty = true;
}
export default {
  id: 'rossby-wave', kind: 'map',
  params: [
    { key: 'm', label: '동서 파수', unit: '개', fmt: v => `${v}개`, sub: () => '지구 한 바퀴에 들어가는 물결의 수', min: 1, max: 8, step: 1, def: 4 },
    { key: 'l', label: '남북 마디 수', unit: '개', fmt: v => `${v}개`, min: 1, max: 4, step: 1, def: 1 },
    { key: 'amp', label: '처음 파동의 남북 바람', unit: 'm/s', min: 0, max: 30, step: 1, def: 15 },
    { key: 'U', label: '적도의 서풍', unit: 'm/s', min: 0, max: 60, step: 0.2, def: 20 },
    { key: 'spin', label: '자전 속도', unit: '배', fmt: v => `지구의 ${v}배`, min: 0, max: 2, step: 0.1, def: 1 },
    { key: 'h', label: '산 높이', unit: 'm', sub: () => '북위 45°, 경도 90°의 가상의 산', min: 0, max: 2000, step: 100, def: 0 },
  ],
  view: { x: [0, 360], z: [-90, 90], unit: 1, wrap: 360, vec: ['u', 'v'], gap: 34, xlabel: '경도 (°)', zlabel: '위도 (°)', xstep: 60, zstep: 30, where: (x, z) => `경도 ${x.toFixed(0)}°, ${z >= 0 ? '북위' : '남위'} ${Math.abs(z).toFixed(0)}°`, lon0: 90, lat0: 40 },
  tMax: 20 * DAY,
  make(p, T = 42) {
    const s = new Sphere({ U: p.U, spin: p.spin, r: p.h ? 1 / (10 * DAY) : 0, nu: p.h ? NU4 : 0, ...(T > 42 ? { T, nlon: 256, nlat: 128, dt: 900 } : {}) });
    if (p.amp) addWave(s, p.m, p.m + p.l, p.amp); if (p.h) s.setMountain(mountain(p.h)); return s;
  },
  seed(s, p, rnd) { // 구면에 고르게. 북위 35~45도에서 출발한 공기는 따로 표시
    const z = Math.asin(2 * rnd() - 1) * DEG; if (rnd() < 0.3) { const b = 35 + 10 * rnd(); return { x: 360 * rnd(), z: b, tag: 1 }; } return { x: 360 * rnd(), z, tag: 0 };
  },
  diag(s, st, p) {
    const o = { ke: 0, vmax: 0, c: NaN, cth: NaN }, q = s.id(p.m, p.m + p.l); s.fresh(); // 파동 에너지(기본류 제외)
    for (let i = 1; i < s.nc; i++) { const b = s.zb[0][i], e = (s.mm[i] ? 2 : 1) * ((s.z[0][i] - b) ** 2 + s.z[1][i] ** 2) / 4; o.ke += e * A * A / s.N[i]; }
    const v = s.field('v'); for (const x of v) o.vmax = Math.max(o.vmax, Math.abs(x));
    if (p.amp && !p.h) { o.cth = phaseSpeed(p) * DAY * DEG; const ph = -Math.atan2(s.z[1][q], s.z[0][q]) / p.m, L = st.l; if (!L) st.l = [s.t, ph]; else { let d = ph - L[1]; const w = 2 * Math.PI / p.m, g = phaseSpeed(p) * (s.t - L[0]); d += w * Math.round((g - d) / w); if (s.t > L[0]) { st.c = d / (s.t - L[0]) * DAY * DEG; if (s.t - L[0] >= 6 * 3600) st.l = [s.t, ph]; } o.c = st.c ?? NaN; } }
    return o;
  },
  note(s, st, p) { const e = s.totals().energy; st.e0 ??= e; return p.h ? '산이 있는 실험에는 마찰과 확산이 있어 에너지가 일정하지 않음' : !st.e0 ? '바람이 없음' : `운동에너지의 상대 변화 ${(e / st.e0 - 1).toExponential(1)}`; },
  stop() { return null; },
};
