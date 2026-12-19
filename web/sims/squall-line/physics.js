// 스콜선의 물리 설정과 진단. 명세 docs/specs/21-squall-line.md (방정식은 12-moist.md, 사운딩과 기포는 13-convective-cell.md)
import { MoistSolver, MC } from '../../core/moist.js';
import { uniform } from '../../core/solver.js';
import { wind } from '../../core/particles.js';
import { sounding, interp, bubble } from '../convective-cell/physics.js';

export const L = 600e3, TOP = 20e3, HS = 2500, TEND = 18000; // 영역의 폭(주기)과 높이, 시어층의 깊이 [m], 모의 시간 [s]
/** 지면에 대한 기본장 바람 [m/s]. 계산 좌표는 +x로 ΔU의 속도로 움직인다 */
export const ground = (z, dU) => dU * Math.min(z / HS, 1);

export class Line extends MoistSolver {
  /** 공기 입자를 중점법으로 옮긴다. 옆으로 나가면 반대쪽으로 들어온다 */
  move(parts, dt) {
    const a = this.xf[0], W = this.xf[this.nx] - a, Z = this.zf[this.nz] * 0.9999, per = x => a + ((x - a) % W + W) % W, cz = z => Math.min(Math.max(z, 0), Z);
    for (const q of parts) {
      const [u1, w1] = wind(this, q.x, q.z), [u2, w2] = wind(this, per(q.x + 0.5 * dt * u1), cz(q.z + 0.5 * dt * w1));
      q.x = per(q.x + dt * u2); q.z = cz(q.z + dt * w2);
    }
  }
  field(name) {
    if (name !== 'baro') return super.field(name);
    const B = super.field('buoy'), { nx, nz } = this, o = new Float32Array(nx * nz), d = 2 * this.dx[3]; // 수평 와도 η = ∂u/∂z − ∂w/∂x의 경압 생성률 −∂B/∂x
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) o[k * nx + i] = -(B[k * nx + (i + 1) % nx] - B[k * nx + (i + nx - 1) % nx]) / d;
    return o;
  }
}

/** p: { dU [m/s], q0 [g/kg] }. opt: 시험용 { L [m], dx [m], dt [s], move: 좌표의 속도 [m/s], bubble, cfg } */
export function make(p, opt = {}) {
  const W = opt.L || L, dx = opt.dx || 500, n = Math.round(W / dx), snd = sounding(p.q0 / 1000), th = interp(snd, 'th'), c = opt.move ?? p.dU;
  const s = new Line({
    geom: 'slab', xf: uniform(W, n).map(x => x - W / 2), zf: uniform(TOP, Math.round(TOP / 500)), dt: opt.dt || 4 * dx / 500, ns: 6, periodic: true,
    theta0: th, qv0: interp(snd, 'qv'), u0: z => ground(z, p.dU) - c, water: ['v', 'c', 'r'], micro: 'kessler',
    turb: { kind: 'smag', Pr: 1 / 3, form: 'cm1' }, damp: { zd: 15e3, alpha: 1 / 300 }, ...opt.cfg,
  });
  if (opt.bubble !== false) s.setMoist((x, z) => ({ th: th(z) + bubble(x, z) }));
  return s;
}

/**
 * 명세 21의 진단. st.j에 앞 시각의 전선 위치(이어 붙인 열 번호)를 기억한다.
 * wmax: 영역 최대 w. front: 전선 위치 [m] (움직이는 좌표, 주기 경계를 넘으면 이어짐). wl: 선의 상승 속도. C: 냉기풀 세기 [m/s].
 * tilt: 상승류의 기울기 [m]. rain: 누적 강수 [kg/m]
 */
export function diagnose(s, st) {
  const { nx, nz } = s, dx = s.dx[3], w = s.field('w'), tr = s.field('thr'), g = s.cfg.g, at = j => ((j % nx) + nx) % nx, cold = j => tr[at(j)] < -1, km = v => Math.round(v * 1e3 / dx);
  let wmax = 0; for (const v of w) if (v > wmax) wmax = v;
  if (st.j === undefined) { for (let i = nx - 1; i >= 0; i--) if (cold(i)) { st.j = i; break; } } else for (let q = km(12); q >= -km(12); q--) if (cold(st.j + q)) { st.j += q; break; }
  const o = { wmax, front: NaN, wl: NaN, C: NaN, tilt: NaN, rain: s.rainTotal };
  if (st.j === undefined) return o;
  const j = st.j; o.front = s.xc[3] + j * dx; o.wl = 0; let sum = 0, n = 0;
  const m = [[0, 0], [0, 0]]; // 고도 1~3 km와 6~9 km의 [Σw⁺x, Σw⁺]
  for (let q = -km(40); q <= km(10); q++) for (let k = 0; k < nz; k++) {
    const v = w[k * nx + at(j + q)], z = s.zc1[k + 3], l = z > 1e3 && z < 3e3 ? 0 : z > 6e3 && z < 9e3 ? 1 : -1;
    if (v > o.wl) o.wl = v; if (v > 0 && l >= 0) { m[l][0] += v * q * dx; m[l][1] += v; }
  }
  o.tilt = m[1][1] > 0 && m[0][1] > 0 ? m[1][0] / m[1][1] - m[0][0] / m[0][1] : NaN;
  for (let q = -km(15); q <= -km(5); q++, n++) {
    let e = 0; for (let k = 0; k < nz; k++) { const c = s.id(0, k), b = g * tr[k * nx + at(j + q)] / (s.thdb[c] * (1 + s.qvb[c] / MC.eps) / (1 + s.qvb[c])); if (b >= 0) break; e -= 2 * b * s.dz[k + 3]; }
    sum += Math.sqrt(e);
  }
  o.C = sum / n; return o;
}
