// 적도 가열에 대한 대기 반응 (Gill 1980): 적도 β평면 선형 천수 방정식 한 층. 명세 docs/specs/17-equatorial-heating.md
// ∂u/∂t − βyv = −∂φ/∂x − αu,  ∂v/∂t + βyu = −∂φ/∂y − αv,  ∂φ/∂t + c²(∂u/∂x + ∂v/∂y) = −αφ − c²Q
// Arakawa C 격자 (φ는 칸 중심, u는 서쪽 면, v는 남쪽 면), 에너지를 보존하는 코리올리 네 점 평균, RK4.
export const DAY = 86400, BETA = 2 * 7.292e-5 / 6.371e6, C = 50; // β [m⁻¹ s⁻¹], 중력파 속도 [m/s]
export const LS = Math.sqrt(C / (2 * BETA)), TS = 1 / Math.sqrt(2 * BETA * C); // Gill의 길이 L* [m], 시간 T* [s]
export const LX = 4e7, LY = 8e6, U0 = 5, Q0 = U0 / LS; // 동서 주기 [m], 남북 반폭 [m], 속도 척도 [m/s], 가열 진폭 [s⁻¹]
export const LH = 2 * LS; // 가열의 동서 반폭 [m]

/** 가열의 동서 구조 F(x) = cos(πx/(2L_h)) (|x| < L_h) */
export const Fx = x => Math.abs(x) < LH ? Math.cos(Math.PI * x / (2 * LH)) : 0;
/** 가열의 남북 구조 D₀ + aD₁ (Y = y/L*) */
export const Gy = (y, a) => { const Y = y / LS; return (1 + a * Y) * Math.exp(-Y * Y / 4); };

export class Equatorial {
  /** @param {{tau?: number, a?: number, dx?: number, dt?: number, heat?: boolean}} o tau: 감쇠 시간 1/α [s] (Infinity면 감쇠 없음) */
  constructor({ tau = 2.5 * DAY, a = 0, dx = 125e3, dt = 1200, heat = true } = {}) {
    const nx = Math.round(LX / dx), ny = Math.round(2 * LY / dx), dy = 2 * LY / ny;
    Object.assign(this, { nx, ny, dx, dy, a, alpha: Number.isFinite(tau) ? 1 / tau : 0, t: 0 });
    this.cfg = { dt };
    this.xc = Float64Array.from({ length: nx }, (_, i) => (i - nx / 2) * dx); // φ, v의 x [m]
    this.yc = Float64Array.from({ length: ny }, (_, j) => -LY + (j + 0.5) * dy); // φ, u의 y [m]
    this.yv = Float64Array.from({ length: ny + 1 }, (_, j) => -LY + j * dy); // v의 y [m] (j = 0, ny는 벽)
    const n = nx * ny, nv = nx * (ny + 1);
    this.S = [new Float64Array(n), new Float64Array(nv), new Float64Array(n)]; // u, v, φ
    this.K = [0, 1, 2, 3].map(() => [new Float64Array(n), new Float64Array(nv), new Float64Array(n)]);
    this.W = [new Float64Array(n), new Float64Array(nv), new Float64Array(n)];
    this.Q = new Float64Array(n); // 가열 [s⁻¹]
    if (heat) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) this.Q[j * nx + i] = Q0 * Fx(this.xc[i]) * Gy(this.yc[j], a);
    this.fv = new Float64Array(nv); // βy_v v 작업 배열
  }
  /** 시간 경향 (u, v, φ) → (du, dv, dφ). 남북 벽의 v는 0 */
  rhs([u, v, p], [du, dv, dp]) {
    const { nx, ny, dx, dy, alpha: al, yv, Q, fv } = this, c2 = C * C;
    for (let j = 0; j <= ny; j++) { const f = BETA * yv[j]; for (let i = 0; i < nx; i++) fv[j * nx + i] = f * v[j * nx + i]; }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i, im = j * nx + (i + nx - 1) % nx, ip = j * nx + (i + 1) % nx;
      // u(i, j): 서쪽 면. 둘레 v는 칸 i−1, i의 남(j)·북(j + 1) 면
      const fvbar = 0.25 * (fv[im] + fv[c] + fv[im + nx] + fv[c + nx]);
      du[c] = fvbar - (p[c] - p[im]) / dx - al * u[c];
      dp[c] = -c2 * ((u[ip] - u[c]) / dx + (v[c + nx] - v[c]) / dy) - al * p[c] - c2 * Q[c];
    }
    for (let i = 0; i < nx; i++) { dv[i] = 0; dv[ny * nx + i] = 0; }
    for (let j = 1; j < ny; j++) {
      const f = BETA * yv[j];
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i, s = c - nx, ip = (i + 1) % nx;
        // v(i, j): 남쪽 면. 둘레 u는 칸 j−1, j의 서(i)·동(i + 1) 면
        const ubar = 0.25 * (u[s] + u[(j - 1) * nx + ip] + u[c] + u[j * nx + ip]);
        dv[c] = -f * ubar - (p[c] - p[s]) / dy - al * v[c];
      }
    }
  }
  step() {
    const { S, K, W } = this, dt = this.cfg.dt;
    const axpy = (o, a, b, h) => { for (let q = 0; q < 3; q++) { const x = o[q], y = a[q], z = b[q]; for (let k = 0; k < x.length; k++) x[k] = y[k] + h * z[k]; } };
    this.rhs(S, K[0]); axpy(W, S, K[0], dt / 2);
    this.rhs(W, K[1]); axpy(W, S, K[1], dt / 2);
    this.rhs(W, K[2]); axpy(W, S, K[2], dt);
    this.rhs(W, K[3]);
    for (let q = 0; q < 3; q++) { const s = S[q], a = K[0][q], b = K[1][q], c = K[2][q], d = K[3][q]; for (let k = 0; k < s.length; k++) s[k] += dt / 6 * (a[k] + 2 * b[k] + 2 * c[k] + d[k]); }
    this.t += dt;
  }
  /** 에너지 노름의 제곱 Σ(u² + v² + φ²/c²)ΔA (명세 E1, E7) */
  energy(U = this.S) { const [u, v, p] = U, dA = this.dx * this.dy; let e = 0; for (let k = 0; k < u.length; k++) e += u[k] * u[k] + p[k] * p[k] / (C * C); for (const x of v) e += x * x; return e * dA; }
  /** ‖∂U/∂t‖_E / (α‖U‖_E) (명세 E7) */
  tendency() { const d = this.K[0]; this.rhs(this.S, d); return Math.sqrt(this.energy(d) / this.energy()) / this.alpha; }
  /** Σφ ΔA와 정상 상태 값 −c²ΣQ ΔA/α (명세 E2) */
  mass() { let m = 0, q = 0; const [, , p] = this.S; for (let k = 0; k < p.length; k++) { m += p[k]; q += this.Q[k]; } const dA = this.dx * this.dy; return { m: m * dA, steady: -C * C * q * dA / this.alpha }; }
  /** RK4 안정 판정 수 (ck_max + βL_y)Δt (명세 E10) */
  omegaDt() { return (C * Math.hypot(2 / this.dx, 2 / this.dy) + BETA * LY) * this.cfg.dt; }
  health() { let ok = true; for (const a of this.S) for (const x of a) if (!Number.isFinite(x)) { ok = false; break; } return { ok, cfl: this.omegaDt(), limit: 2 }; }
  /** 칸 중심의 값. h: φ/g [m], conv: 하층 수렴 [10⁻⁶ s⁻¹], u, v [m/s], Q: 가열 [10⁻⁶ s⁻¹] */
  field(name) {
    const { nx, ny, dx, dy } = this, [u, v, p] = this.S, o = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i, ip = j * nx + (i + 1) % nx;
      o[c] = name === 'h' ? p[c] / 9.81 : name === 'u' ? 0.5 * (u[c] + u[ip]) : name === 'v' ? 0.5 * (v[c] + v[c + nx]) : name === 'Q' ? this.Q[c] * 1e6
        : -((u[ip] - u[c]) / dx + (v[c + nx] - v[c]) / dy) * 1e6;
    }
    return o;
  }
  grid() { return { nx: this.nx, nz: this.ny, xc: this.xc, zc: this.yc }; }
  /** 적도 줄(가운데 두 칸 중심 줄의 평균)의 칸 중심 값 (명세 '설정'의 정의) */
  equator(name) { const f = this.field(name), { nx, ny } = this, a = (ny / 2 - 1) * nx, b = (ny / 2) * nx; return Float64Array.from({ length: nx }, (_, i) => 0.5 * (f[a + i] + f[b + i])); }
}
