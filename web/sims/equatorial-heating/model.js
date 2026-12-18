// 적도 가열 반응 탭의 조절값과 진단. 물리는 physics.js, 명세 docs/specs/17-equatorial-heating.md
// 화면 좌표는 솔버 좌표(가열 중심이 0)를 20,000 km 옮겨 0~40,000 km가 동서 주기 영역이 되게 한다.
import { Equatorial, DAY, TS } from './physics.js';

const S = 2e7; // 화면 x = 솔버 x + S [m]
const km = x => Math.round(x / 1e3).toLocaleString('en');
const side = x => x >= 0 ? `동쪽 ${km(x)} km` : `서쪽 ${km(-x)} km`;

export default {
  id: 'equatorial-heating', kind: 'map',
  params: [
    { key: 'tau', label: '감쇠 시간 1/α', unit: '일', fmt: v => `${v}일`, sub: p => `ε = αT* = ${(TS / (p.tau * DAY)).toFixed(3)}, 켈빈파의 감쇠 거리 c/α = ${km(50 * p.tau * DAY)} km`, min: 1, max: 10, step: 0.5, def: 2.5 },
    { key: 'a', label: '가열의 남북 비대칭 a', fmt: v => v === 0 ? '0 (적도 대칭)' : v > 0 ? `${v} (북쪽 가열, 남쪽 냉각)` : `${v} (남쪽 가열, 북쪽 냉각)`, sub: () => '가열의 남북 구조 (1 + aY)exp(−Y²/4), Y = y / 1,045 km', min: -1, max: 1, step: 0.5, def: 0 },
  ],
  view: { x: [5, 35], z: [-5, 5], unit: 1e6, vec: ['u', 'v'], gap: 34, xlabel: '동서 거리 (천 km, 가열 중심 20)', zlabel: '남북 거리 (천 km)', zstep: 1,
    where: (x, z) => `가열 중심에서 ${side((x - 20) * 1e6)}, 적도에서 ${z >= 0 ? '북' : '남'}쪽 ${km(Math.abs(z) * 1e6)} km` },
  tMax: 30 * DAY,
  make(p, o = {}) {
    const s = new Equatorial({ tau: p.tau * DAY, a: p.a, ...o });
    s.kq = s.Q.reduce((m, q, k, Q) => q > Q[m] ? k : m, 0); // 가열이 가장 강한 칸
    s.grid = () => ({ nx: s.nx, nz: s.ny, xc: s.xc.map(x => x + S), zc: s.yc });
    s.move = () => {}; // 입자 없음
    return s;
  },
  seed: () => ({ x: S, z: 0, tag: 0 }),
  diag(s) {
    const u = s.equator('u'), cv = s.field('conv'), { nx } = s; let lo = 0, hi = 0, wm = 0;
    for (let i = 1; i < nx; i++) { if (u[i] < u[lo]) lo = i; if (u[i] > u[hi]) hi = i; }
    const U = s.field('u'), V = s.field('v'); for (let k = 0; k < U.length; k++) wm = Math.max(wm, Math.hypot(U[k], V[k]));
    const h = s.field('h'); let kh = 0; for (let k = 1; k < h.length; k++) if (h[k] < h[kh]) kh = k; // 가장 낮은 하층 지오퍼텐셜 고도
    return { umin: u[lo], umax: u[hi], xmin: s.xc[lo] / 1e3, xmax: s.xc[hi] / 1e3, wmax: wm, conv: cv[s.kq], hmin: h[kh], xh: s.xc[kh % nx] / 1e3, yh: s.yc[Math.floor(kh / nx)] / 1e3, tend: s.t > 0 ? s.tendency() : 1 };
  },
  note(s) { const d = this.diag(s); return `적도의 동풍 최대 ${(-d.umin).toFixed(1)} m/s (가열 중심에서 ${side(d.xmin * 1e3)}), 서풍 최대 ${d.umax.toFixed(1)} m/s (${side(d.xmax * 1e3)})`; },
  stop: () => null,
};
