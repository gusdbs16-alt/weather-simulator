// 태풍 탭의 조절값과 진단. 물리 설정은 physics.js (명세 docs/specs/10-typhoon.md)
import { make, diag, DAY } from './physics.js';

/** 물 수지: (영역의 물 − 처음 물 − (증발 − 강수))/처음 물. 닫힌 영역이므로 0이어야 한다 */
const budget = s => (s.water() - s.W0tot - (s.evap - s.rainTotal)) / s.W0tot;

export default {
  id: 'typhoon',
  params: [
    { key: 'sst', label: '해수면 온도', unit: '°C', min: 26, max: 30, step: 1, def: 28 },
    { key: 'ck', label: '교환 계수 비 C_K/C_D', unit: '', min: 0.5, max: 1.5, step: 0.25, def: 1 },
  ],
  view: { x: [0, 300], z: [0, 20], unit: 1000, ratio: 0.42, mirror: true },
  tMax: 12 * DAY,
  make(p) { return make(p); },
  // 입자: 절반은 경계층(0~1.5 km), 절반은 그 위. 반지름 300 km 안
  seed(s, p, rnd) { const low = rnd() < 0.5; return { x: 300e3 * Math.sqrt(rnd()), z: rnd() * (low ? 1.5e3 : 18e3), tag: low ? 1 : 0 }; },
  diag(s, st) {
    if (st.m0 === undefined) st.m0 = s.totals().mass;
    const d = diag(s);
    return { vmax: d.vmax, v1: d.v1, dp: d.dp, rmw: d.v1 >= 17 ? d.rmw : NaN, day: s.t / DAY };
  },
  note(s, st) { return `건조 공기 질량의 상대 오차 ${(s.totals().mass / st.m0 - 1).toExponential(1)}, 물 수지의 상대 오차 ${budget(s).toExponential(1)}`; },
  stop() { return null; },
};
