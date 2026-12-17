// 열기포의 물리 설정. 명세 docs/specs/07-thermal.md
import { Solver, uniform, stretched } from '../../core/solver.js';
import { moveSection } from '../../core/particles.js';

export const R = 2000, H = 4000, TOP = 400; // 영역 반지름과 높이, 멈추는 기준이 되는 상단 두께 [m]
export const KV = 10;                        // 점성·확산 계수 [m²/s]
export const z0 = p => 1.5 * p.a;            // 초기 중심 고도 [m]
/** 속도 규모 √(g Δθ/θ̄ · 2a) [m/s] */
export const scale = p => Math.sqrt(9.81 * p.dT / 300 * 2 * p.a);
const shape = (p, r, z) => { const L = Math.hypot(r, z - z0(p)) / p.a; return L <= 1 ? Math.cos(Math.PI * L / 2) ** 2 : 0; };

/** p: {dT [K], a [m], G [K/km]}. dx: 안쪽 격자 간격 */
export function make(p, { dx = 25, K = KV } = {}) {
  const n = 25 / dx, s = new Solver({ geom: 'cyl', xf: stretched(R, 50 * n, dx, 30 * n), zf: uniform(H, 160 * n), dt: dx / 100, ns: 6, K, theta0: z => 300 + p.G / 1000 * z });
  s.setTheta((r, z) => p.dT * shape(p, r, z));
  // 상승 고도를 재는 표시 입자: 초기 열기포 안에 고르게 놓고, 대표하는 공기 질량을 가중값으로 준다
  s.parcels = []; const d = p.a / 20;
  for (let r = d / 2; r < p.a; r += d) for (let z = z0(p) - p.a + d / 2; z < z0(p) + p.a; z += d) if (Math.hypot(r, z - z0(p)) < p.a) s.parcels.push({ x: r, z, m: r * s.rhob[s.id(0, Math.floor(z / dx))] });
  s.m0 = s.parcels.reduce((a, q) => a + q.m, 0); s.zc0 = center(s);
  const step = s.step.bind(s); s.step = () => { step(); moveSection(s, s.parcels, s.cfg.dt); };
  return s;
}
/** 초기 열기포 안에 있던 공기의 질량 가중 평균 고도 [m] */
export const center = s => s.parcels.reduce((a, q) => a + q.m * q.z, 0) / s.m0;
export const inside = (p, r, z) => Math.hypot(r, z - z0(p)) < p.a;
/** θ′이 초기 최댓값의 10 % 이상인 가장 높은 곳 [m] */
export function top(s, p) { for (let k = s.nz - 1; k >= 0; k--) for (let i = 0; i < s.nx; i++) if (s.th[s.id(i, k)] >= 0.1 * p.dT) return s.zc1[k + 3]; return 0; }
