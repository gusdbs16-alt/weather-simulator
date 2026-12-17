// 돌풍전선: Straka et al. (1993) 밀도류. 명세 docs/specs/01-gust-front.md
import { Solver, uniform } from '../../core/solver.js';

const LX = 25600, LZ = 6400;

/** 지표 θ' = thr 인 가장 먼 위치 [m] */
export function frontPos(s, thr = -1) {
  for (let i = s.nx - 1; i > 0; i--) {
    const a = s.th[s.id(i - 1, 0)], b = s.th[s.id(i, 0)];
    if (a <= thr && b > thr) return s.xc[i + 2] + (thr - a) / (b - a) * (s.xc[i + 3] - s.xc[i + 2]);
  }
  return 0;
}

/** 냉기풀 강도 C = √(2∫−B dz). 전선 뒤 1~3 km 기둥마다 지표부터 부력이 처음 0이 되는 높이까지 적분해 평균 */
export function coldPoolC(s, front) {
  let sum = 0, n = 0;
  for (let i = 0; i < s.nx; i++) {
    const x = s.xc[i + 3]; if (x > front - 1000 || x < front - 3000) continue;
    let q = 0;
    for (let k = 0; k < s.nz; k++) { const c = s.id(i, k), B = -s.cfg.g * (s.R[c] - s.Rb[c]) / s.Rb[c]; if (B >= 0) break; q -= 2 * B * s.dz[k + 3]; }
    sum += Math.sqrt(q); n++;
  }
  return n ? sum / n : 0;
}

export default {
  id: 'gust-front',
  params: [
    { key: 'dT', label: '초기 온도 섭동', unit: 'K', min: -20, max: -3, step: 1, def: -15 },
    { key: 'zc', label: '한기 중심 고도', unit: 'km', min: 2, max: 4, step: 0.25, def: 3 },
    { key: 'xr', label: '한기 수평 반경', unit: 'km', min: 2, max: 6, step: 0.5, def: 4 },
    { key: 'K', label: '점성·확산 계수', unit: 'm²/s', min: 40, max: 200, step: 5, def: 75 },
  ],
  view: { x: [0, 25.6], z: [0, 6.4], unit: 1000 },
  tMax: 900,
  make(p, dx = 100) {
    const s = new Solver({ xf: uniform(LX, Math.round(LX / dx)), zf: uniform(LZ, Math.round(LZ / dx)), dt: dx / 100, ns: 6, K: p.K, diffForm: 'straka' });
    s.setTheta((x, z, pi) => { const L = Math.hypot(x / (p.xr * 1000), (z / 1000 - p.zc) / 2); return L <= 1 ? p.dT * (Math.cos(Math.PI * L) + 1) / 2 / pi : 0; });
    return s;
  },
  seed(s, p, rnd) { // 입자: 절반은 냉기 안, 절반은 주변 공기
    for (;;) {
      const cold = rnd() < 0.5, x = rnd() * (cold ? p.xr * 1000 : LX * 0.8), z = rnd() * (cold ? LZ : LZ * 0.6);
      const L = Math.hypot(x / (p.xr * 1000), (z / 1000 - p.zc) / 2);
      if (cold === (L < 0.75)) return { x, z, tag: cold ? 1 : 0 };
    }
  },
  diag(s, st) {
    const front = frontPos(s), ui = Float64Array.from({ length: s.nx }, (_, i) => Math.abs(s.u[s.id(i, 0)]));
    const h = st.h || (st.h = []); if (front > 4000) h.push([s.t, front]);
    while (h.length > 2 && s.t - h[0][0] > 60) h.shift();
    const speed = h.length > 1 && h.at(-1)[0] - h[0][0] >= 30 ? (h.at(-1)[1] - h[0][1]) / (h.at(-1)[0] - h[0][0]) : NaN;
    return { front: front ? front / 1000 : NaN, speed, C: front > 4000 ? coldPoolC(s, front) : NaN, gust: Math.max(...ui), thmin: s.minmax('th')[0] };
  },
  stop(s) { return frontPos(s) > 23000 ? '전선이 측면 경계에 접근하여 적분을 중단했습니다. 이후의 결과는 경계의 영향을 받습니다.' : null; },
};
