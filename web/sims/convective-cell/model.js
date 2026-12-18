// 대류셀 생애주기 탭의 조절값과 진단. 물리 설정은 physics.js (명세 docs/specs/13-convective-cell.md)
import { make, TEND } from './physics.js';
import { vRain } from '../../core/moist.js';

/** 물 수지: (영역의 물 + 누적 강수 − 처음 물)/처음 물. 지면 플럭스가 없으므로 0이어야 한다 */
const budget = s => (s.water() + s.rainTotal - s.evap - s.W0tot) / s.W0tot;

export default {
  id: 'convective-cell',
  params: [
    { key: 'q0', label: '하층 수증기 혼합비 q_v0', unit: 'g/kg', min: 12, max: 16, step: 1, def: 14 },
  ],
  view: { x: [0, 30], z: [0, 16], unit: 1000, mirror: true },
  tMax: TEND,
  make(p) { return make(p); },
  // 입자: 절반은 기포 아래 경계층(0~2 km), 절반은 주변 공기
  seed(s, p, rnd) { const low = rnd() < 0.5; return { x: rnd() * (low ? 15e3 : 40e3), z: rnd() * (low ? 2e3 : 14e3), tag: low ? 1 : 0 }; },
  diag(s, st) {
    if (st.m0 === undefined) st.m0 = s.totals().mass;
    const { nx, nz, R, vol } = s, w = s.field('w'), qc = s.field('qc'), qr = s.field('qr'), th = s.field('th');
    let wmax = 0, wmin = 0, top = NaN, rate = 0, thmin = 0;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const j = k * nx + i; if (w[j] > wmax) wmax = w[j]; if (w[j] < wmin) wmin = w[j]; if (qc[j] >= 1e-4 && !(s.zc1[k + 3] <= top)) top = s.zc1[k + 3]; }
    for (let i = 0; i < nx; i++) { const c = s.id(i, 0), rho = R[c] / vol[c]; rate = Math.max(rate, rho * vRain(rho, qr[i]) * qr[i] * 3600); thmin = Math.min(thmin, th[i]); }
    // 누적 강수: 반쪽 영역 값의 2배 (전체 폭 160 km, 단면 폭 1 m당) [t/m]
    return { wmax, wmin, top: top / 1000, rate, rain: 2 * s.rainTotal / 1000, thmin };
  },
  note(s, st) { return `건조 공기 질량의 상대 오차 ${(s.totals().mass / st.m0 - 1).toExponential(1)}, 물 수지의 상대 오차 ${budget(s).toExponential(1)}`; },
  stop() { return null; },
};
