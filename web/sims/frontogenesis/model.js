// 전선 형성: 2차원 비정역학 Boussinesq Eady 문제. 명세 docs/specs/16-frontogenesis.md
// 솔버(physics.js)를 그대로 쓰고, 화면용 장과 해상도 한계 판정만 여기서 더한다.
import { Front, DAY, G, THETA0 } from './physics.js';
import M from './mode.json' with { type: 'json' };

const RLIM = 1.05; // 진동 지수 한계 (명세 16)

export default {
  id: 'frontogenesis', kind: 'section',
  params: [
    { key: 'UH', label: '고도 10 km의 기본 바람 U_H', unit: 'm/s', sub: p => `연직 시어 ${(p.UH / 10).toFixed(1)} m/s/km, 남북 온도 경도 ${(1e-4 * p.UH / 1e4 * THETA0 / G * 1e6).toFixed(1)} K/1,000 km`, min: 10, max: 25, step: 5, def: 20 },
    { key: 'th', label: '처음 지표 온위 섭동의 진폭', unit: 'K', fmt: v => `${v.toFixed(1)} K`, min: 0.5, max: 2, step: 0.5, def: 1 },
  ],
  view: { x: [0, 4000], z: [0, 10], unit: 1000, ratio: 0.36, wrap: 4e6, vec: ['u', 'w'], xlabel: '동서 거리 (km)', zlabel: '고도 (km)', where: (x, z) => `x ${x.toFixed(0)} km, 고도 ${z.toFixed(2)} km` },
  tMax: 10 * DAY,
  make(p, o = {}) {
    const s = new Front({ UH: p.UH, th0: p.th, mode: M.modes.find(m => m.UH === p.UH), ...o });
    s.grid = () => ({ nx: s.nx, nz: s.nz, xc: s.xc, zc: s.zc });
    s.field = name => {
      s.fresh(); const { g, C, nx, N, f } = s, o = new Float32Array(C), c = THETA0 / G;
      switch (name) {
        case 'th': for (let p = 0; p < C; p++) o[p] = c * g.b[p]; return o; // 온위 섭동 [K]
        case 'thtot': for (let p = 0; p < C; p++) o[p] = c * (N * N * s.zc[(p / nx) | 0] + g.b[p]); return o; // θ − θ₀ (기본 성층 포함, y = 0) [K]
        case 'v': o.set(g.v); return o;
        case 'u': o.set(g.u); return o;
        case 'w': o.set(g.w); return o;
        case 'zeta': for (let p = 0; p < C; p++) o[p] = g.vx[p] / f; return o; // 연직 와도 / f
      }
      throw new Error('없는 장: ' + name);
    };
    s.move = () => {}; // 입자 없음
    return s;
  },
  seed() { return { x: 0, z: 0, tag: 0 }; },
  diag(s) { const d = s.diag(); s.last = d; return { G: d.sfc.G, Gt: d.top.G, z: d.sfc.z, zt: d.top.z, width: d.sfc.width / 1e3 }; },
  note(s) { const d = s.last || s.diag(); return `지표 전선 강도 G ${d.sfc.G.toFixed(2)}, 지표 와도의 최댓값 ${d.sfc.z.toFixed(1)}f, 전선 폭 ${(d.sfc.width / 1e3).toFixed(0)} km`; },
  stop(s) {
    const d = s.diag(); s.last = d;
    return d.sfc.R > RLIM || d.top.R > RLIM ? '전선의 폭이 이 모델의 동서 해상도(격자 간격과 초점성)로 나타낼 수 있는 한계에 이르러 전선 양쪽에 수치 진동이 생기기 시작했으므로 적분을 멈췄습니다. 이후의 계산은 방정식의 해를 나타내지 못합니다.' : null;
  },
};
