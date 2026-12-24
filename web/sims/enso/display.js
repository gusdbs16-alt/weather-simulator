// 엘니뇨·라니냐의 화면 값. 계산은 coupled.js, 여기서는 칸 중심으로 평균하거나 단위를 바꾸기만 한다. 명세 docs/specs/09b-enso-coast.md
import { Coupled } from './coupled.js';
import { P, DAY, DEG, NA, NX, I0, LS, EPSA } from './physics.js';
const TOP = 42 * DEG; // 화면(위도 40°까지)보다 조금 넓게 보내는 줄
export class EnsoMap extends Coupled {
  constructor(o) { super(o); const { yc, ny, sea, pac, nx } = this; this.j0 = yc.findIndex(y => y > -TOP); this.j1 = ny - this.j0; this.i0 = I0; this.xm = Float64Array.from({ length: nx }, (_, i) => (i + 0.5) * this.dx); this.ym = yc.slice(this.j0, this.j1);
    this.wet = Uint8Array.from({ length: nx }, (_, i) => this.eq.some(j => sea[j * nx + i]) ? 1 : 0); this.wp = Uint8Array.from({ length: nx }, (_, i) => this.eq.some(j => pac[j * nx + i]) ? 1 : 0); // 적도(|y| ≤ 200 km)에 바다 칸, 태평양 칸이 있는 칸 열
    this.te = new Float64Array(nx); this.log(); }
  step() { super.step(); if (this.t >= this.hist.length * 30 * DAY - 1) this.log(); }
  /** 시간–경도 단면용 기록: 30일마다 적도(|y| ≤ 200 km)의 바다 칸 평균 */
  log() { const h = Float32Array.from(this.heq()), T = Float32Array.from(this.eqMean(this.T, this.te, false)); for (let i = 0; i < this.nx; i++) if (!this.wet[i]) h[i] = T[i] = NaN; this.hist.push({ h, T }); }
  /** 적도의 수온약층 깊이 편차 [m]: 태평양 전체 평균, 동태평양(T_E와 같은 칸) 평균, 최댓값 */
  depth() { const h = this.heq(), P0 = [], E0 = []; for (let i = 0; i < this.nx; i++) if (this.wp[i]) P0.push(h[i]); for (const i of this.box) if (this.wet[i]) E0.push(h[i]); const m = a => a.reduce((x, y) => x + y, 0) / a.length; return { all: m(P0), east: m(E0), max: Math.max(...P0.map(Math.abs)) }; }
  /** 적도, 바람 중심(x = 0.5L)의 바람응력 편차 [N/m²] */
  stress() { this.wind(); const i = I0 + NX / 2 - 1; return (this.gill ? this.sx[i] * 0.5 - this.s2[i] * 1.5 : 0) * P.rho * P.H + this.amp * P.rho * P.H * this.A[i]; }
  /** 화면의 줄 j(격자 전체에서 센 번호), 칸 c에서 무차원 u′, v′, ε_a p′ + F_aD₀ (하층 수렴). wind() 뒤에 부른다 */
  gillAt(w, c, y) { const { q0, q2, Fa } = this, Y = y / LS, e = Math.exp(-Y * Y / 4); return w === 'v' ? (Fa[c] + 4 * EPSA * q2[c]) * Y * e : w === 'c' ? EPSA * (0.5 * q0[c] * e + 0.5 * q2[c] * (Y * Y + 1) * e) + Fa[c] * e : 0.5 * q0[c] * e + 0.5 * q2[c] * (Y * Y - 3) * e; }
  grid() { return { nx: this.nx, nz: this.ym.length, xc: this.xm, zc: this.ym }; }
  /** 화면의 값. 바다의 값은 육지와 대륙붕(수심 200 m보다 얕은 곳)에서 NaN.
   *  sst [K], h [m], u, v [m/s] (칸 중심의 해류), tau [N/m²], ua, va [m/s] (하층 바람), conv [10⁻⁶ s⁻¹] (하층 수렴), hovT, hovh (시간–경도) */
  field(name) {
    const { nx, j0, j1, sea, pac, u, v, ym: gy } = this, o = new Float32Array(nx * (j1 - j0)).fill(NaN);
    if (name === 'hovh' || name === 'hovT') { const k = name === 'hovh' ? 'h' : 'T', q = new Float32Array(nx * 244).fill(NaN); this.hist.slice(0, 244).forEach((a, j) => q.set(a[k], j * nx)); return q; }
    const ocean = f => { for (let j = j0; j < j1; j++) for (let i = 0; i < nx; i++) { const p = j * nx + i; if (sea[p]) o[p - j0 * nx] = f(p, i, j); } return o; };
    if (name === 'sst') return ocean(p => this.T[p]); if (name === 'h') return ocean(p => this.h[p]);
    if (name === 'u') return ocean((p, i) => 0.5 * (u[p] + u[i ? p - 1 : p - 1 + nx])); if (name === 'v') return ocean((p, i, j) => 0.5 * (v[p] + (j ? v[p - nx] : 0)));
    this.wind(); const kb = this.amp * P.rho * P.H, mu = this.q.mu, X = this.X, A = (p, i, y) => pac[p] ? kb * Math.exp(-(((X[i] - P.x0) / P.Lx) ** 2) - (y / P.Ly) ** 2) : 0;
    const air = f => { for (let j = 0; j < gy.length; j++) for (let i = 0; i < nx; i++) o[j * nx + i] = f((j + j0) * nx + i, i, gy[j]); return o; };
    if (!this.gill) return name === 'conv' ? o : air((p, i, y) => name === 'va' ? 0 : A(p, i, y) / (name === 'tau' ? 1 : P.kappa)); // 통계 대기: 정해진 모양의 바람응력만 있다
    if (name === 'tau') return air((p, i, y) => mu * this.gillAt('u', i, y) + A(p, i, y));                                       // 초기 바람 τ_b는 바람응력에만 넣는다
    const f = name === 'conv' ? mu / P.kappa / LS * 1e6 : mu / P.kappa, w = name === 'ua' ? 'u' : name === 'va' ? 'v' : 'c'; return air((p, i, y) => f * this.gillAt(w, i, y));
  }
  move() {} // 편차의 해류만 풀므로 입자의 실제 이동을 나타낼 수 없다
  health() { const { u, v, h, T, N } = this; let m = 0; for (let p = 0; p < N; p++) m += u[p] * u[p] + v[p] * v[p] + h[p] * h[p] + T[p] * T[p]; return { ok: Number.isFinite(m), cfl: P.c * this.q.dt / this.dx }; }
}
