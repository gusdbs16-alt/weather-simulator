// 지균 조절: f평면 비선형 회전 천수 방정식 (이중 주기, 푸리에 의사 스펙트럴, RK4). 명세 docs/specs/14-geostrophic-adjustment.md
//   ∂u/∂t = (ζ + f)v − ∂B/∂x − s u,  ∂v/∂t = −(ζ + f)u − ∂B/∂y − s v,  B = gη + (u² + v²)/2   (벡터 불변형, 명세의 이류형과 같은 식)
//   ∂η/∂t = −∂((H + η)u)/∂x − ∂((H + η)v)/∂y − s η
//   모든 변수에 −ν∇⁸ (적분 인자). 단위 SI
import { FFT2 } from '../../core/fft.js';

export const G = 9.81, OMEGA = 7.292e-5, DAY = 86400, C0 = 100;

export class ShallowWater {
  /**
   * o: { n 격자 수, L 영역 한 변 [m], lat [°], c 중력파 속도 [m/s], dt [s], nuHours (k_max에서 e-감쇠 시간 [h], 0이면 없음),
   *      sponge: { x0 [m], w [m], s0 [1/s] } 또는 null }
   */
  constructor({ n = 256, L = 2e7, lat = 45, c = C0, dt = 300, nuHours = 3, sponge = { x0: 7e6, w: 3e6, s0: 1 / 3600 } } = {}) {
    const C = n * n, H = c * c / G, f = 2 * OMEGA * Math.sin(lat * Math.PI / 180), dx = L / n;
    Object.assign(this, { n, nx: n, nz: n, C, L, dx, lat, c, H, f, Ld: c / f, t: 0 }); this.cfg = { dt };
    this.fft = new FFT2(n);
    const Z = () => new Float64Array(C); this.Z = Z;
    this.S = [Z(), Z(), Z(), Z(), Z(), Z()];               // 상태: û (re, im), v̂, η̂
    this.Y = this.S.map(Z); this.K = [0, 1, 2, 3].map(() => this.S.map(Z));
    this.g = { u: Z(), v: Z(), e: Z(), z: Z(), a: Z(), b: Z(), c: Z(), d: Z(), w1: Z(), w2: Z() };
    this.kx = new Float64Array(n); for (let i = 0; i < n; i++) this.kx[i] = 2 * Math.PI * (i < n / 2 ? i : i - n) / L;
    const kc = (2 / 3) * Math.PI / dx; this.kc = kc; this.kmax = Math.SQRT2 * kc;
    this.mask = new Uint8Array(C); this.K2 = Z();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i; this.mask[p] = Math.abs(this.kx[i]) <= kc && Math.abs(this.kx[j]) <= kc ? 1 : 0; this.K2[p] = this.kx[i] ** 2 + this.kx[j] ** 2; }
    this.nu = nuHours ? 1 / (nuHours * 3600 * this.kmax ** 8) : 0; this.setDt(dt);
    this.xc = Float64Array.from({ length: n }, (_, i) => (i - n / 2) * dx); this.yc = this.xc;
    this.s = Z(); this.sponge = sponge;
    if (sponge) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const d = Math.max(Math.abs(this.xc[i]), Math.abs(this.yc[j])); this.s[j * n + i] = d > sponge.x0 ? sponge.s0 * ((d - sponge.x0) / sponge.w) ** 2 : 0; }
    this.dirty = true;
  }
  setDt(dt) { this.cfg.dt = dt; this.e = this.K2.map(K => Math.exp(-this.nu * K ** 4 * dt / 2)); }

  /** 실수 격자 두 장 → 스펙트럼 두 벌 (re, im), 2/3 마스크 적용 */
  toSpec(a, b, ar, ai, br, bi) {
    const { n, C, mask } = this, R = this.g.w1, I = this.g.w2; R.set(a); I.set(b); this.fft.run(R, I, false);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i, q = (n - j) % n * n + (n - i) % n, M = mask[p]; ar[p] = M * 0.5 * (R[p] + R[q]); ai[p] = M * 0.5 * (I[p] - I[q]); br[p] = M * 0.5 * (I[p] + I[q]); bi[p] = M * 0.5 * (R[q] - R[p]); }
    void C;
  }
  /** 스펙트럼 두 벌 → 실수 격자 두 장 */
  toGrid(ar, ai, br, bi, a, b) { for (let p = 0; p < this.C; p++) { a[p] = ar[p] - bi[p]; b[p] = ai[p] + br[p]; } this.fft.run(a, b, true); }

  /** 상태 S의 격자값 u, v, η, ζ를 g에 */
  grids(S) {
    const { n, kx, g } = this, zr = this.g.c, zi = this.g.d;
    this.toGrid(S[0], S[1], S[2], S[3], g.u, g.v);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i; zr[p] = -(kx[i] * S[3][p] - kx[j] * S[1][p]); zi[p] = kx[i] * S[2][p] - kx[j] * S[0][p]; } // ζ̂ = i k_x v̂ − i k_y û
    const zero = this.zero || (this.zero = this.Z()); this.toGrid(S[4], S[5], zr, zi, g.e, g.z); void zero;
  }
  tend(S, O) {
    this.grids(S); const { n, C, kx, g, f, H, s } = this, { u, v, e, z, a, b } = g, t = this.t6 || (this.t6 = [0, 1, 2, 3, 4, 5].map(() => this.Z()));
    for (let p = 0; p < C; p++) { const q = z[p] + f; a[p] = q * v[p] - s[p] * u[p]; b[p] = -q * u[p] - s[p] * v[p]; }
    this.toSpec(a, b, O[0], O[1], O[2], O[3]);
    for (let p = 0; p < C; p++) { a[p] = G * e[p] + 0.5 * (u[p] * u[p] + v[p] * v[p]); b[p] = (H + e[p]) * u[p]; }
    this.toSpec(a, b, t[0], t[1], t[2], t[3]);                // B̂, F̂x
    for (let p = 0; p < C; p++) { a[p] = (H + e[p]) * v[p]; b[p] = s[p] * e[p]; }
    this.toSpec(a, b, t[4], t[5], O[4], O[5]);                // F̂y, (sη)^
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = j * n + i, X = kx[i], Y = kx[j];
      O[0][p] += X * t[1][p]; O[1][p] -= X * t[0][p];         // −i k_x B̂
      O[2][p] += Y * t[1][p]; O[3][p] -= Y * t[0][p];         // −i k_y B̂
      O[4][p] = -O[4][p] + X * t[3][p] + Y * t[5][p]; O[5][p] = -O[5][p] - X * t[2][p] - Y * t[4][p]; // −i k·F̂ − (sη)^
    }
  }
  step() {
    const { C, S, K, Y, e } = this, dt = this.cfg.dt, L = [0, 1, 2, 3, 4, 5];
    this.tend(S, K[0]); for (const c of L) for (let p = 0; p < C; p++) Y[c][p] = e[p] * (S[c][p] + 0.5 * dt * K[0][c][p]);
    this.tend(Y, K[1]); for (const c of L) for (let p = 0; p < C; p++) Y[c][p] = e[p] * S[c][p] + 0.5 * dt * K[1][c][p];
    this.tend(Y, K[2]); for (const c of L) for (let p = 0; p < C; p++) Y[c][p] = e[p] * (e[p] * S[c][p] + dt * K[2][c][p]);
    this.tend(Y, K[3]); for (const c of L) for (let p = 0; p < C; p++) { const E = e[p]; S[c][p] = E * E * S[c][p] + dt / 6 * (E * E * K[0][c][p] + 2 * E * (K[1][c][p] + K[2][c][p]) + K[3][c][p]); }
    this.t += dt; this.dirty = true;
  }
  fresh() { if (this.dirty) { this.grids(this.S); this.dirty = false; } }

  /** 격자값으로 초기화 (u, v, η) */
  set(u, v, eta) { const { S } = this; this.toSpec(Float64Array.from(u), Float64Array.from(v), S[0], S[1], S[2], S[3]); const z = this.Z(); this.toSpec(Float64Array.from(eta), z, S[4], S[5], this.Z(), this.Z()); this.t = 0; this.dirty = true; }

  /** 선형 위치 소용돌이도 역산의 최종 상태 (현재 상태의 q로 계산): { eta, u, v } 격자 */
  balanced() {
    const { n, C, S, kx, f, H, Ld, K2 } = this, er = this.Z(), ei = this.Z();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = j * n + i, qr = -(kx[i] * S[3][p] - kx[j] * S[1][p]) - f / H * S[4][p], qi = kx[i] * S[2][p] - kx[j] * S[0][p] - f / H * S[5][p];
      const d = -(f / G) / (K2[p] + 1 / (Ld * Ld)); er[p] = d * qr; ei[p] = d * qi;
    }
    const c = G / f, ur = this.Z(), ui = this.Z(), vr = this.Z(), vi = this.Z();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i; ur[p] = c * kx[j] * ei[p]; ui[p] = -c * kx[j] * er[p]; vr[p] = -c * kx[i] * ei[p]; vi[p] = c * kx[i] * er[p]; } // u = −(g/f)∂η/∂y, v = (g/f)∂η/∂x
    const u = this.Z(), v = this.Z(), eta = this.Z(), w = this.Z(); this.toGrid(ur, ui, vr, vi, u, v); this.toGrid(er, ei, this.Z(), this.Z(), eta, w);
    void C; return { u, v, eta };
  }

  field(name) {
    this.fresh(); const { C, g, f, kx, n, S } = this, o = new Float32Array(C);
    switch (name) {
      case 'eta': o.set(g.e); return o;
      case 'u': o.set(g.u); return o;
      case 'v': o.set(g.v); return o;
      case 'speed': for (let p = 0; p < C; p++) o[p] = Math.hypot(g.u[p], g.v[p]); return o;
      case 'zeta': for (let p = 0; p < C; p++) o[p] = g.z[p] / f; return o;   // 상대 와도 / f
      case 'div': { const a = this.Z(), b = this.Z(), r = this.Z(), i2 = this.Z(); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i; r[p] = -(kx[i] * S[1][p] + kx[j] * S[3][p]); i2[p] = kx[i] * S[0][p] + kx[j] * S[2][p]; } this.toGrid(r, i2, this.Z(), this.Z(), a, b); for (let p = 0; p < C; p++) o[p] = a[p] / f; return o; } // 발산 / f
    }
    throw new Error('없는 장: ' + name);
  }
  /** 원점에서 반지름 R 안의 선형 에너지와 비선형 에너지 [J/(kg) × m² 단위의 면적분, 밀도 1] , 질량 ∫(H + η) dA */
  energy(R = Infinity, fld = null) {
    this.fresh(); const { n, xc, yc, H, dx } = this, u = fld ? fld.u : this.g.u, v = fld ? fld.v : this.g.v, e = fld ? fld.eta : this.g.e, A = dx * dx;
    let lin = 0, nl = 0, mass = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = j * n + i; mass += (H + e[p]) * A; if (xc[i] ** 2 + yc[j] ** 2 > R * R) continue; const k = u[p] * u[p] + v[p] * v[p]; lin += 0.5 * (H * k + G * e[p] * e[p]) * A; nl += 0.5 * ((H + e[p]) * k + G * e[p] * e[p]) * A; }
    return { lin, nl, mass };
  }
  grid() { return { nx: this.n, nz: this.n, xc: this.xc, zc: this.yc }; }
  health() { this.fresh(); let m = 0; for (let p = 0; p < this.C; p++) m = Math.max(m, Math.hypot(this.g.u[p], this.g.v[p])); return { ok: Number.isFinite(m) && m < 300, cfl: (this.c + m) * this.cfg.dt * this.kmax, limit: 2 }; }
  wind(x, y) { const { n, L, g } = this; const X = ((x / L + 0.5) % 1 + 1) % 1 * n, Yy = ((y / L + 0.5) % 1 + 1) % 1 * n, i = Math.floor(X) % n, j = Math.floor(Yy) % n, a = X - Math.floor(X), b = Yy - Math.floor(Yy), i2 = (i + 1) % n, j2 = (j + 1) % n, at = F => (1 - b) * ((1 - a) * F[j * n + i] + a * F[j * n + i2]) + b * ((1 - a) * F[j2 * n + i] + a * F[j2 * n + i2]); return [at(g.u), at(g.v)]; }
  move(parts, dt) { this.fresh(); const h = this.L / 2; for (const q of parts) { const [u, v] = this.wind(q.x, q.z), [a, b] = this.wind(q.x + dt / 2 * u, q.z + dt / 2 * v); q.x = ((q.x + dt * a + h) % this.L + this.L) % this.L - h; q.z = ((q.z + dt * b + h) % this.L + this.L) % this.L - h; } }
}

/** 처음 상태. kind: 'h' 높이 혹(진폭 A [m]) 또는 'v' 소용돌이(최대 풍속 vm [m/s] 또는 로스비 수 Ro). Lr: 반지름 [m] */
export function init(s, { kind = 'h', Lr = 1e6, A = 10, vm = 1, Ro = null } = {}) {
  const { n, xc, yc, C, f } = s, u = new Float64Array(C), v = new Float64Array(C), e = new Float64Array(C);
  const Psi = -(Ro !== null ? Ro * f * Lr * Lr / 4 : vm * Lr / Math.sqrt(2 / Math.E)); // Ψ < 0: 반시계 방향
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = j * n + i, x = xc[i], y = yc[j], g = Math.exp(-(x * x + y * y) / (Lr * Lr));
    if (kind === 'h') e[p] = A * g;
    else { u[p] = 2 * Psi * y / (Lr * Lr) * g; v[p] = -2 * Psi * x / (Lr * Lr) * g; } // u = −∂ψ/∂y, v = ∂ψ/∂x
  }
  s.set(u, v, e); return s;
}

/** 탭과 시험이 같이 쓰는 생성 함수. p: { wind (bool), L [km], lat [°] } */
export function make(p, o = {}) {
  const s = new ShallowWater({ lat: p.lat, ...o });
  init(s, { kind: p.wind ? 'v' : 'h', Lr: p.L * 1000, A: o.A ?? 10, vm: o.vm ?? 1, Ro: o.Ro ?? null });
  s.final = s.balanced(); s.Rc = p.L * 1000 + 3 * s.Ld; s.E0 = s.energy(s.Rc).lin; s.Einf = s.energy(s.Rc, s.final).lin;
  return s;
}
