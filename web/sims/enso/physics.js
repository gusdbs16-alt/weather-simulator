// 엘니뇨·라니냐: 적도 β평면 1.5층 해양(장파 근사, 켈빈파와 로스비파로 전개) + 적도 해수면 온도 + 온도에 비례하는 바람응력.
// 명세 docs/specs/09-enso.md. 단위 SI
export const DAY = 86400, YEAR = 365 * DAY;
export const P = { H: 150, c: 2.5, beta: 2.28e-11, rho: 1025, r: 1 / (2.5 * YEAR), L: 1.5e7, eps: 1 / (60 * DAY), gE: 0.15, hs: 40, x0: 0.5, Lx: 0.15, Ly: 9e5, yav: 2e5, kick: 60 * DAY };
export const RE = Math.sqrt(P.c / P.beta); // 적도 변형반경 [m]
const YMAX = 2e6, DY = 5e4, YS = 5e5;      // 지도의 남북 범위와 간격, 표시용 해수면 온도의 남북 폭 [m]

/** 정규직교 에르미트 함수 ψ_0 … ψ_{M−1} (y는 변형반경으로 나눈 값) */
export function hermite(M, y) { const f = [Math.PI ** -0.25 * Math.exp(-y * y / 2)]; f.push(Math.SQRT2 * y * f[0]); for (let n = 1; n < M - 1; n++) f.push(Math.sqrt(2 / (n + 1)) * y * f[n] - Math.sqrt(n / (n + 1)) * f[n - 1]); return f; }

export class Enso {
  /** o: {mu [N/m²/K], tb [N/m²], N 로스비파 수, nx, dt, r, steady: 계속 부는 바람 [N/m²]} */
  constructor(o = {}) {
    const q = { mu: 0, tb: 0, N: 15, nx: 150, dt: 6 * 3600, r: P.r, steady: 0, ...o }, { N, nx } = q, M = 2 * N + 1; this.q = q; this.cfg = { dt: q.dt }; this.t = 0; this.nx = nx; this.N = N; this.dx = P.L / nx;
    this.n = Array.from({ length: N }, (_, j) => 2 * j + 1); this.speed = [P.c, ...this.n.map(n => -P.c / (2 * n + 1))];
    // 남북 방향 사영: 바람의 모양, 적도 평균, 전체 적분
    const tau = new Float64Array(M), av = new Float64Array(M), I = new Float64Array(M), h = 0.002, inb = Math.round(P.yav / RE / h); let nb = 0;
    for (let i = -8000; i <= 8000; i++) { const y = i * h, s = hermite(M, y), g = Math.exp(-((y * RE / P.Ly) ** 2)), b = Math.abs(i) <= inb; nb += b; for (let m = 0; m < M; m++) { tau[m] += s[m] * g * h; I[m] += s[m] * h; if (b) av[m] += s[m]; } }
    const k = 1 / (P.rho * P.H * P.c); this.F = [k * tau[0], ...this.n.map(n => k * (n * tau[n + 1] - Math.sqrt(n * (n + 1)) * tau[n - 1]) / (2 * n + 1))]; this.kt = tau.map(v => k * v);
    this.hm = [0.5 * av[0] / nb, ...this.n.map(n => 0.5 * (av[n + 1] + Math.sqrt((n + 1) / n) * av[n - 1]) / nb)];
    this.east = [Math.SQRT1_2]; for (let j = 1; j < N; j++) { const m = this.n[j - 1]; this.east.push(this.east[j - 1] * Math.sqrt((m + 2) / (m + 3))); } // R_n = east·q₀
    this.west = this.n.map(n => I[n - 1] / Math.sqrt(n * (n + 1)) / I[0]);                                                                                      // q₀ = Σ west·R_n
    const X = this.X = Float64Array.from({ length: nx }, (_, i) => (i + 0.5) / nx); this.xc = X.map(x => x * P.L);
    this.A = X.map(x => Math.exp(-(((x - P.x0) / P.Lx) ** 2))); this.gam = X.map(x => P.eps * P.gE * 0.5 * (1 + Math.tanh((x - 0.5) / 0.1)));
    this.box = []; X.forEach((x, i) => { if (x > 0.6 && x < 0.9) this.box.push(i); });
    const A = () => Array.from({ length: N + 2 }, () => new Float64Array(nx)); this.s = A(); this.k = A(); this.w = A(); // [q₀, R₁, R₃, …, T]
    this.f = new Float64Array(nx + 1); this.he = new Float64Array(nx); this.yc = Float64Array.from({ length: 2 * YMAX / DY + 1 }, (_, j) => -YMAX + j * DY); this.psi = Array.from(this.yc, y => hermite(M, y / RE)); this.hist = []; this.log();
  }
  TE(T = this.s.at(-1)) { let a = 0; for (const i of this.box) a += T[i]; return a / this.box.length; }
  /** 서태평양에서 부는 바람응력 편차의 크기 [N/m²] */
  stress(t = this.t, T) { return this.q.mu * this.TE(T) + (t < P.kick ? this.q.tb : 0) + this.q.steady; }
  /** 적도(|y| ≤ 200 km) 수온약층 깊이 편차 [m] */
  heq(s = this.s) { const h = this.he.fill(0); for (let m = 0; m <= this.N; m++) { const a = P.H * this.hm[m], q = s[m]; for (let i = 0; i < h.length; i++) h[i] += a * q[i]; } return h; }

  /** 한 모드의 이류 경향. a: 들어오는 쪽 벽의 값. 3차 풍상 유한체적 */
  adv(q, sp, a, out) {
    const n = q.length, f = this.f, at = sp > 0 ? i => q[i] : i => q[n - 1 - i]; // 진행 방향으로 센 칸
    f[0] = a; f[1] = -0.5 * a + 1.25 * at(0) + 0.25 * at(1); for (let i = 2; i < n; i++) f[i] = (-at(i - 2) + 5 * at(i - 1) + 2 * at(i)) / 6; f[n] = (2 * at(n - 3) - 7 * at(n - 2) + 11 * at(n - 1)) / 6;
    const v = Math.abs(sp) / this.dx; for (let i = 0; i < n; i++) out[sp > 0 ? i : n - 1 - i] = -v * (f[i + 1] - f[i]); return f[n];
  }
  /** 벽 값: 동쪽 벽에 닿은 켈빈파와 서쪽 벽에 닿은 로스비파 */
  walls(s) { const n = this.nx, q = s[0]; let w = 0; for (let j = 0; j < this.N; j++) { const a = s[j + 1]; w += this.west[j] * (2 * a[2] - 7 * a[1] + 11 * a[0]) / 6; } return [w, (2 * q[n - 3] - 7 * q[n - 2] + 11 * q[n - 1]) / 6]; }
  rhs(s, t, k) {
    const [w, e] = this.walls(s), T = s.at(-1), tau = this.stress(t, T), h = this.heq(s), nx = this.nx, r = this.q.r;
    for (let m = 0; m <= this.N; m++) { this.adv(s[m], this.speed[m], m ? this.east[m - 1] * e : w, k[m]); const F = this.F[m] * tau; for (let i = 0; i < nx; i++) k[m][i] += F * this.A[i] - r * s[m][i]; }
    const kT = k.at(-1); for (let i = 0; i < nx; i++) kT[i] = -P.eps * T[i] + this.gam[i] * P.hs * Math.tanh(h[i] / P.hs);
  }
  step() {
    const { s, k, w, nx } = this, dt = this.q.dt; let a = s;
    for (const [g, at] of [[1 / 3, 0], [1 / 2, 1 / 3], [1, 1 / 2]]) { this.rhs(a, this.t + at * dt, k); for (let m = 0; m < s.length; m++) for (let i = 0; i < nx; i++) w[m][i] = s[m][i] + g * dt * k[m][i]; a = w; }
    this.s = w; this.w = s; this.t += dt; if (this.t >= this.hist.length * 30 * DAY - 1) this.log();
  }
  /** 시간–경도 단면용 기록: 30일마다 적도의 값 */
  log() { this.hist.push({ h: Float32Array.from(this.heq()), T: Float32Array.from(this.s.at(-1)) }); }

  grid() { return { nx: this.nx, nz: this.yc.length, xc: this.xc, zc: this.yc }; }
  field(name) {
    const { nx, s, N, psi, n } = this, ny = this.yc.length, o = new Float32Array(nx * ny), T = s.at(-1), tau = this.stress();
    if (name === 'hovh' || name === 'hovT') { const k = name === 'hovh' ? 'h' : 'T', q = new Float32Array(nx * 244).fill(NaN); this.hist.slice(0, 244).forEach((a, j) => q.set(a[k], j * nx)); return q; }
    if (name === 'sst') { for (let j = 0, p = 0; j < ny; j++) { const g = Math.exp(-((this.yc[j] / YS) ** 2)); for (let i = 0; i < nx; i++, p++) o[p] = T[i] * g; } return o; }
    if (name === 'tau') { for (let j = 0, p = 0; j < ny; j++) { const g = Math.exp(-((this.yc[j] / P.Ly) ** 2)); for (let i = 0; i < nx; i++, p++) o[p] = tau * this.A[i] * g; } return o; }
    const amp = name === 'h' ? 0.5 * P.H : 0.5 * P.c, sg = name === 'h' ? 1 : -1; let V = null;
    if (name === 'v') { // R_n 식에서 거꾸로 구한 남북 흐름의 계수
      this.rhs(s, this.t, this.k); V = n.map((m, j) => { const a = RE / (P.c * Math.sqrt(2 * (m + 1))), q = s[j + 1], k = this.k[j + 1]; return Float64Array.from(q, (v, i) => { const l = Math.max(i - 1, 0), u = Math.min(i + 1, nx - 1); return a * (k[i] + P.c * (q[u] - q[l]) / ((u - l) * this.dx) + this.q.r * v - this.kt[m + 1] * tau * this.A[i]); }); }); }
    for (let j = 0; j < ny; j++) for (let m = 0; m <= N; m++) {
      const y = psi[j], g = V ? m ? P.c * y[n[m - 1]] : 0 : amp * (m ? y[n[m - 1] + 1] + sg * Math.sqrt((n[m - 1] + 1) / n[m - 1]) * y[n[m - 1] - 1] : y[0]), q = V ? V[m - 1] : s[m]; if (!g) continue;
      for (let i = 0, p = j * nx; i < nx; i++, p++) o[p] += g * q[i]; }
    return o;
  }
  move() {} // 편차의 해류만 풀므로 입자의 실제 이동을 나타낼 수 없다
  health() { let m = 0; for (const a of this.s) for (const v of a) m = Math.max(m, Math.abs(v)); return { ok: Number.isFinite(m), cfl: P.c * this.q.dt / this.dx }; }
}
