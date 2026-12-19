// 스콜선 탭의 조절값과 진단. 물리 설정은 physics.js (명세 docs/specs/21-squall-line.md)
import { make, diagnose, TEND } from './physics.js';

export default {
  id: 'squall-line',
  params: [
    { key: 'dU', label: '하층 바람 차 ΔU (지면~2.5 km)', unit: 'm/s', min: 0, max: 25, step: 5, def: 20 },
    { key: 'q0', label: '하층 수증기 혼합비 q_v0', unit: 'g/kg', min: 13, max: 16, step: 1, def: 14 },
  ],
  view: { x: [-100, 60], z: [0, 16], unit: 1000, ratio: 0.42, gap: 30 },
  tMax: TEND,
  make(p) { return make(p); },
  // 입자: 절반은 시어층(0~2.5 km), 절반은 그 위의 공기. 전 영역에 고르게 둔다
  seed(s, p, rnd) { const low = rnd() < 0.5; return { x: -300e3 + rnd() * 600e3, z: low ? rnd() * 2500 : 2500 + rnd() * 11500, tag: low ? 1 : 0 }; },
  diag(s, st, p) {
    if (st.m0 === undefined) { st.m0 = s.totals().mass; st.h = []; }
    const d = diagnose(s, st); st.h.push([s.t, d.front]);
    // 전선 이동 속도 [m/s, 지면 기준]: 앞선 30분의 평균 (냉기가 생긴 지 30분이 지난 뒤부터)
    const a = st.h.findLast(q => q[0] <= s.t - 1800 && Number.isFinite(q[1]));
    return { wl: d.wl, front: d.front / 1000, speed: a ? (d.front - a[1]) / (s.t - a[0]) + p.dU : NaN, C: d.C, dU: p.dU, tilt: d.tilt / 1000, rain: d.rain / 1000 };
  },
  note(s, st) { return `건조 공기 질량의 상대 오차 ${(s.totals().mass / st.m0 - 1).toExponential(1)}, 물 수지의 상대 오차 ${((s.water() + s.rainTotal - s.W0tot) / s.W0tot).toExponential(1)}`; },
  stop() { return null; },
};
