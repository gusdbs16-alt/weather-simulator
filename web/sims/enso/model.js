// 엘니뇨·라니냐 탭의 조절값과 진단. 물리는 physics.js
import { Enso, YEAR, RE, hermite } from './physics.js';
import { land, coast, LON0 } from './coast.js';
const lon = x => { const l = LON0 + x * 1e3 / (6371 * Math.PI / 180); return l <= 180 ? `${l.toFixed(0)}°E` : `${(360 - l).toFixed(0)}°W`; }; // 지도에 겹친 실제 경도
const YC = Float64Array.from({ length: 141 }, (_, j) => -3.5e6 + j * 5e4); // 지도의 남북 위치 ±3,500 km, 50 km 간격 [m]. 표시할 곳만 바꾸며 풀이와는 무관하다
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
export default {
  id: 'enso', kind: 'map',
  params: [
    { key: 'mu', label: '결합 세기 μ', unit: 'N/m²/K', fmt: v => `${v.toFixed(3)} N/m²/K`, sub: () => '동태평양 수온 편차 1 K당 바람응력 편차', min: 0, max: 0.026, step: 0.001, def: 0.022 },
    { key: 'tb', label: '초기 60일의 바람응력 편차', unit: 'N/m²', fmt: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)} N/m²`, sub: p => p.tb > 0 ? '서풍 편차 (무역풍 약화)' : p.tb < 0 ? '동풍 편차 (무역풍 강화)' : '편차 없음', min: -0.05, max: 0.05, step: 0.01, def: 0.03 },
  ],
  view: { x: [-1.5, 15], z: [-3.5, 3.5], dom: [0, 15], unit: 1e6, vec: ['u', 'v'], gap: 40, xlabel: '서쪽 해안에서의 거리 (천 km)', zlabel: '남북 (천 km)', zstep: 1, geo: { land, coast }, where: (x, z) => `${x < 0 ? '계산 영역 밖' : `서쪽 해안에서 ${(x * 1000).toFixed(0)} km`} (약 ${lon(x)}), 적도에서 ${z >= 0 ? '북' : '남'}쪽 ${(Math.abs(z) * 1000).toFixed(0)} km` },
  tMax: 20 * YEAR,
  make: p => { const s = new Enso({ mu: p.mu, tb: p.tb }); s.yc = YC; s.psi = Array.from(YC, y => hermite(2 * s.N + 1, y / RE)); return s; },
  seed: () => ({ x: 0, z: 0, tag: 0 }),
  diag(s) { const h = s.heq(); return { TE: s.TE(), hall: mean(h), hE: mean(s.box.map(i => h[i])), tau: s.stress() * 100 }; },
  note(s) { return `적도 수온약층 깊이 편차의 최댓값 ${Math.max(...s.heq().map(Math.abs)).toFixed(0)} m (평균 깊이 150 m)`; },
  stop: () => null,
};
