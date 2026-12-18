// 지균 조절: f평면 비선형 회전 천수 방정식. 명세 docs/specs/14-geostrophic-adjustment.md
// 화면 좌표는 솔버의 원점(영역 중심)을 7,000 km만큼 옮겨 0~14,000 km가 흡수층 안쪽 영역이 되게 한다.
import { make as build, DAY } from './physics.js';

const S = 7e6; // 화면 좌표 = 솔버 좌표 + S [m]
const at0 = (s, f) => f[(s.n / 2) * s.n + s.n / 2]; // 원점의 격자값

export default {
  id: 'geostrophic-adjustment', kind: 'map',
  params: [
    { key: 'wind', label: '처음 불균형을 소용돌이 바람으로 설정 (해제하면 높이 혹)', type: 'bool', def: false },
    { key: 'L', label: '처음 불균형의 반지름 L', unit: 'km', sub: p => `로스비 변형반경 L_d = ${Math.round(100 / (2 * 7.292e-5 * Math.sin(p.lat * Math.PI / 180)) / 1000).toLocaleString('en')} km의 ${(p.L * 1000 * 2 * 7.292e-5 * Math.sin(p.lat * Math.PI / 180) / 100).toFixed(2)}배`, min: 500, max: 2500, step: 250, def: 1000 },
    { key: 'lat', label: '위도', unit: '°', fmt: v => `북위 ${v}°`, min: 30, max: 60, step: 5, def: 45 },
  ],
  view: { x: [0, 14], z: [0, 14], unit: 1e6, vec: ['u', 'v'], gap: 34, xlabel: '동서 거리 (천 km)', zlabel: '남북 거리 (천 km)', where: (x, z) => `중심에서 동쪽 ${((x - 7) * 1000).toFixed(0)} km, 북쪽 ${((z - 7) * 1000).toFixed(0)} km` },
  tMax: 5 * DAY,
  make(p, o = {}) {
    const s = build(p, o), L = s.L, h = L / 2;
    s.grid = () => ({ nx: s.n, nz: s.n, xc: s.xc.map(x => x + S), zc: s.yc.map(y => y + S) });
    s.move = (parts, dt) => { // 중점법. 솔버 좌표에서 계산하고 주기 경계로 접는다
      s.fresh(); const fold = x => ((x + h) % L + L) % L - h;
      for (const q of parts) { const x = q.x - S, y = q.z - S, [u, v] = s.wind(x, y), [a, b] = s.wind(x + dt / 2 * u, y + dt / 2 * v); q.x = fold(x + dt * a) + S; q.z = fold(y + dt * b) + S; }
    };
    return s;
  },
  seed(s, p, rnd) { const x = 2 * S * rnd(), z = 2 * S * rnd(); return { x, z, tag: Math.hypot(x - S, z - S) < p.L * 1000 ? 1 : 0 }; }, // 처음 불균형 안에서 출발한 공기를 진하게
  diag(s) {
    s.fresh(); const e = s.energy(s.Rc); let wm = 0; for (let i = 0; i < s.C; i++) wm = Math.max(wm, Math.hypot(s.g.u[i], s.g.v[i]));
    return { eta0: at0(s, s.g.e), etaInf: at0(s, s.final.eta), E: e.lin / s.E0, Einf: s.Einf / s.E0, wmax: wm };
  },
  note(s) { return `조절 영역(반지름 ${Math.round(s.Rc / 1000).toLocaleString('en')} km) 안에 남은 에너지 비 ${(s.energy(s.Rc).lin / s.E0).toFixed(3)}, 선형 이론의 최종 상태 ${(s.Einf / s.E0).toFixed(3)}`; },
  stop() { return null; },
};
