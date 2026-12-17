// 토네이도 형성의 물리 설정: Fiedler (1994) 실험통, doi:10.1080/07055900.1994.9649501. 명세 docs/specs/06-tornado.md
import { Solver, stretched, CONST } from '../../core/solver.js';

export const H = 10000; // 통 높이 [m]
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
