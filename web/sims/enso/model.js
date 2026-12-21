// 엘니뇨·라니냐 탭의 조절값과 진단. 물리는 physics.js
import { Enso, YEAR, P, DEG, NA, NX, I0 } from './physics.js';
import { land, coast } from './coast.js';
const LW = I0 * 360 / NA, LE = (I0 + NX) * 360 / NA; // 대양의 서쪽·동쪽 해안 경도 [°E]
const EW = l => l % 180 === 0 ? `${l % 360 ? 180 : 0}°` : l % 360 < 180 ? `${l % 360}°E` : `${360 - l % 360}°W`, NS = l => l ? `${Math.abs(l)}°${l > 0 ? 'N' : 'S'}` : '0°';
/** 지도와 시간–경도 단면이 함께 쓰는 경도 축. 격자의 x는 경도 0°에서 동쪽으로 잰 거리 [m] */
export const geoView = { x: [80, 290], unit: DEG, xlabel: '경도', xt: [90, 120, 150, 180, 210, 240, 270].map(l => [l, EW(l)]), dom: [LW, LE], geo: { land, coast } };
const where = (x, z) => `${EW(Math.round(x))}, ${NS(Math.round(z))}${x < LW || x > LE ? ' (대양 밖)' : ''}`;
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
export default {
  id: 'enso', kind: 'map',
  params: [
    { key: 'gill', label: '대기 순환 계산 (Gill 모델)', type: 'bool', def: true },
    { key: 's', label: '결합 세기 (기준값에 대한 비)', unit: '', fmt: v => `${v.toFixed(2)}`, sub: p => `기준값 ${p.gill ? P.muG : P.muS} N/m²/K`, min: 0, max: 1.2, step: 0.05, def: 1 },
    { key: 'tb', label: '초기 60일의 바람응력 편차', unit: 'N/m²', fmt: v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)} N/m²`, sub: p => p.tb > 0 ? '서풍 편차 (무역풍 약화)' : p.tb < 0 ? '동풍 편차 (무역풍 강화)' : '편차 없음', min: -0.05, max: 0.05, step: 0.01, def: 0.03 },
  ],
  view: { ...geoView, z: [-40, 40], vec: ['ua', 'va'], gap: 40, zlabel: '위도', zt: [-40, -20, 0, 20, 40].map(l => [l, NS(l)]), where },
  tMax: 20 * YEAR,
  make: p => new Enso({ atm: p.gill ? 'gill' : 'stat', mu: p.s * (p.gill ? P.muG : P.muS), tb: p.tb }),
  seed: () => ({ x: 0, z: 0, tag: 0 }),
  diag(s) { const h = s.heq(); return { TE: s.TE(), hall: mean(h), hE: mean(s.box.map(i => h[i])), tau: s.stress() * 100 }; },
  note(s) { return `적도 수온약층 깊이 편차의 최댓값 ${Math.max(...s.heq().map(Math.abs)).toFixed(0)} m (평균 깊이 150 m)`; },
  stop: () => null,
};
