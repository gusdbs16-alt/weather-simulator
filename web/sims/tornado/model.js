// 토네이도 형성: Fiedler (1994) 실험통, doi:10.1080/07055900.1994.9649501. 명세 docs/specs/06-tornado.md
import { Solver, stretched, CONST } from '../../core/solver.js';

const H = 10000; // 통 높이 [m]
export const GRID = { nr: 110, nz: 80, dr0: 0.005, dz0: 0.004, dt: 0.4 };
/** 위로 갈수록 커지는 점성의 배율 ν(z)/ν₀. Fiedler (1994) 식 14, ν₁ = 2×10⁻³ (무차원), ν₀ = 1/Re */
export const NU1 = 2e-3;
export const viscProfile = Re => z => 1 + (NU1 * Re - 1) * 0.5 * (1 + Math.tanh(4 * (z / H - 0.7)));

/** 처방한 부력 (무차원, 식 12). 중심축의 연직 적분이 0.5다 */
const buoyancy = (r, z) => 1.264 * Math.exp(-10 * r * r - 20 * (z - 0.5) ** 2);

/** 기본장과 설정. W: 부력이 줄 수 있는 속도 규모 √(2∫b dz). 바깥 벽의 v = 0은 원문 그림에서 추론한 조건이다 (명세 개정 3) */
export function config({ Om, Re, noslip, W }, grid = GRID) {
  return {
    xf: stretched(2 * H, grid.nr, grid.dr0 * H, 30), zf: stretched(H, grid.nz, grid.dz0 * H),
    dt: grid.dt, ns: 6, g: 0, geom: 'cyl', swirl: true, K: W * H / Re, Kz: viscProfile(Re), wallOmega: Om * W / H,
    bc: { bottom: noslip ? 'noslip' : 'free', top: 'free', right: 'noslip' },
    force: (r, z) => W * W / H * buoyancy(r / H, z / H),
  };
}
/** 전체가 강체 회전하며 원심력과 기압이 평형인 상태 */
export function spinUp(s, om) {
  const { cp, Rd, p0 } = CONST, R = s.xf[s.nx];
  s.setSwirl(r => om * r, r => p0 * (Math.pow(1 + om * om * (r * r - R * R / 2) / (2 * cp * 300), cp / Rd) - 1));
}

export default {
  id: 'tornado',
  params: [
    { key: 'Om', label: '회전비 Ω', unit: '', min: 0, max: 0.1, step: 0.005, def: 0.025 },
    { key: 'W', label: '부력에 의한 속도 규모 W', unit: 'm/s', min: 20, max: 30, step: 5, def: 30 },
    { key: 'Re', label: '레이놀즈수 Re', unit: '', min: 2000, max: 4000, step: 500, def: 4000 },
    { key: 'noslip', label: '지표 마찰', type: 'bool', def: true },
  ],
  view: { x: [0, 5], z: [0, 10], unit: 1000, mirror: true },
  tMax: p => 40 * H / p.W,
  make(p) { const c = config(p), s = new Solver(c); spinUp(s, c.wallOmega); return s; },
  seed(s, p, rnd) { const r = H * (0.1 + 0.9 * Math.sqrt(rnd())), low = rnd(); return { x: r, z: H * (low < 0.7 ? 0.12 * rnd() : 0.5 * rnd()), phi: 2 * Math.PI * rnd(), tag: low < 0.7 ? 1 : 0, life: 600 + 1800 * rnd() }; },
  diag(s, st, p) {
    const v = s.field('v'), w = s.field('w'), om = s.cfg.wallOmega; let vm = 0, zv = 0, rv = 0;
    for (let k = 0; k < s.nz; k++) for (let i = 0; i < s.nx; i++) { const a = v[k * s.nx + i] - om * s.xc[i + 3]; if (a > vm) { vm = a; zv = s.zc1[k + 3]; rv = s.xc[i + 3]; } }
    let k = 0; while (s.zc1[k + 3] < 0.2 * H) k++;
    const rho = s.rhob[s.id(0, 5)];
    const on = vm > 0.05 * p.W; // 소용돌이가 생기기 전에는 최댓값의 위치가 의미 없다
    return { vmax: vm, limit: p.W * Math.SQRT1_2, zv: on ? zv / 1000 : NaN, rv: on ? rv / 1000 : NaN, pmin: (s.p[s.id(0, 0)] - s.p[s.id(s.nx - 1, 0)] + 0.5 * rho * (om * s.xf[s.nx]) ** 2) / 100, waxis: w[k * s.nx], };
  },
  stop() { return null; },
};
