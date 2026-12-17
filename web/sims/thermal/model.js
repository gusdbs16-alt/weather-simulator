// 열기포 탭의 조절값과 진단. 물리 설정은 physics.js
import { R, H, TOP, make, center, inside, top } from './physics.js';

export default {
  id: 'thermal',
  params: [
    { key: 'dT', label: '초기 온위 섭동 Δθ', unit: 'K', min: 0.5, max: 3, step: 0.25, def: 2 },
    { key: 'a', label: '열기포 반지름', unit: 'm', min: 200, max: 400, step: 25, def: 250 },
    { key: 'G', label: '온위의 연직 경도 Γ', unit: 'K/km', min: 0, max: 6, step: 0.5, def: 0 },
  ],
  view: { x: [0, 1.75], z: [0, 3.5], unit: 1000, mirror: true },
  tMax: 1200,
  make: p => make(p),
  seed(s, p, rnd) { // 입자: 1/4은 열기포 안, 나머지는 주변 공기
    const hot = rnd() < 0.25;
    for (;;) { const x = (hot ? p.a : 0.875 * R) * Math.sqrt(rnd()), z = (hot ? 2.5 * p.a : 0.9 * H) * rnd(); if (inside(p, x, z) === hot) return { x, z, tag: hot ? 1 : 0 }; }
  },
  diag(s, st, p) { const w = s.field('w'); return { zc: center(s) / 1000, top: top(s, p) / 1000 || NaN, wmax: Math.max(...w), wmin: Math.min(...w), thmax: s.minmax('th')[1] }; },
  stop(s, p) { return top(s, p) > H - TOP ? '열기포가 상부 경계에 접근하여 적분을 중단했습니다. 이후의 결과는 경계의 영향을 받습니다.' : null; },
};
