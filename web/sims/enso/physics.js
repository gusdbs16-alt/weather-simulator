// 엘니뇨·라니냐: 적도 β평면 1.5층 해양(장파 근사, 켈빈파와 로스비파로 전개) + 적도 해수면 온도 + 대기(통계 대기 또는 Gill 대기).
// 명세 docs/specs/09-enso.md (2026-12-22 개정 초안 3). 단위 SI
export const DAY = 86400, YEAR = 365 * DAY;
const AE = 6.371e6, OM = 7.292e-5;
export const BETA = 2 * OM / AE;                     // β = 2Ω/a [m⁻¹ s⁻¹] (해양과 대기에 같은 값)
export const NA = 400, I0 = 137, NX = 174;           // 적도 한 바퀴의 칸 수, 대양 서쪽 칸, 대양 칸 수 (기본 격자)
export const DXA = 2 * Math.PI * AE / NA;            // 칸 너비 [m]
export const DEG = AE * Math.PI / 180;               // 경도·위도 1°의 길이 [m]
export const P = {
  H: 150, c: 2.5, beta: BETA, rho: 1025, r: 1 / (2.5 * YEAR), L: NX * DXA, eps: 1 / (60 * DAY), gE: 0.15, hs: 40, x0: 0.5, Lx: 0.15, Ly: 9e5, yav: 2e5, kick: 60 * DAY,
  ca: 30, alpha: 1 / (2 * DAY), kappa: 0.0187,       // Gill 대기: 중력파 속도 [m/s], 감쇠율 [s⁻¹], 선형 항력 2ρ_aC_D|ū| [N m⁻² (m/s)⁻¹]
  Lh: 5e5,                                           // Gill 가열의 동서 평활 e-배 반폭 [m] (명세 '가열의 동서 평활')
  muS: 0.0187, muG: 0.00622,                         // 기준 결합 세기 [N/m²/K] (명세 '기준 결합 세기': 독립 고유값에서 성장률 0.30/년)
};
export const RE = Math.sqrt(P.c / P.beta);           // 해양 변형반경 [m]
export const LS = Math.sqrt(P.ca / (2 * BETA)), TS = 1 / Math.sqrt(2 * BETA * P.ca), EPSA = P.alpha * TS; // Gill의 L* [m], T* [s], ε_a
const YMAX = 4.45e6, DY = 5e4, YS = 5e5;              // 화면의 남북 범위와 간격, 표시용 해수면 온도의 남북 폭 [m]

/** 정규직교 에르미트 함수 ψ_0 … ψ_{M−1} (y는 변형반경으로 나눈 값) */
export function hermite(M, y) { const f = [Math.PI ** -0.25 * Math.exp(-y * y / 2)]; f.push(Math.SQRT2 * y * f[0]); for (let n = 1; n < M - 1; n++) f.push(Math.sqrt(2 / (n + 1)) * y * f[n] - Math.sqrt(n / (n + 1)) * f[n - 1]); return f; }

export class Enso {
  /** o: {atm 'stat'|'gill', mu 결합 세기 [N/m²/K], tb 초기 60일 바람 [N/m²], N 로스비파 수, nx 대양 칸 수(150의 배수), dt, r, steady 계속 부는 바람 [N/m²]} */
  constructor(o = {}) {
    const q = { atm: 'stat', mu: 0, tb: 0, N: 30, nx: NX, dt: 6 * 3600, r: P.r, steady: 0, ...o }, { N, nx } = q, M = 2 * N + 1; this.q = q; this.cfg = { dt: q.dt }; this.t = 0; this.nx = nx; this.N = N; this.dx = P.L / nx;
    this.gill = q.atm === 'gill'; this.na = NA * nx / NX; this.i0 = I0 * nx / NX; this.M = M;
    this.n = Array.from({ length: N }, (_, j) => 2 * j + 1); this.speed = [P.c, ...this.n.map(n => -P.c / (2 * n + 1))];
    // 남북 방향 사영 (η = y/R): 통계 대기 바람의 모양, Gill 바람의 두 구조 a_m, b_m, 적도 평균, 전체 적분
    const ts = new Float64Array(M), ga = new Float64Array(M), gb = new Float64Array(M), av = new Float64Array(M), I = new Float64Array(M), h = 0.002, inb = Math.round(P.yav / RE / h); let nb = 0;
    for (let i = -10000; i <= 10000; i++) { const y = i * h, s = hermite(M, y), g = Math.exp(-((y * RE / P.Ly) ** 2)), Y = y * RE / LS, d = Math.exp(-Y * Y / 4), b = Math.abs(i) <= inb; nb += b;
      for (let m = 0; m < M; m++) { ts[m] += s[m] * g * h; ga[m] += s[m] * d * h; gb[m] += s[m] * (Y * Y - 3) * d * h; I[m] += s[m] * h; if (b) av[m] += s[m]; } }
    this.ga = ga; this.gb = gb; const k = 1 / (P.rho * P.H * P.c); this.kts = ts.map(v => k * v); this.kga = ga.map(v => 0.5 * k * v); this.kgb = gb.map(v => 0.5 * k * v); // 응력의 ψ_m 성분 → q 식의 강제
    this.hm = [0.5 * av[0] / nb, ...this.n.map(n => 0.5 * (av[n + 1] + Math.sqrt((n + 1) / n) * av[n - 1]) / nb)];
    this.east = [Math.SQRT1_2]; for (let j = 1; j < N; j++) { const m = this.n[j - 1]; this.east.push(this.east[j - 1] * Math.sqrt((m + 2) / (m + 3))); } // R_n = east·q₀
    this.west = this.n.map(n => I[n - 1] / Math.sqrt(n * (n + 1)) / I[0]);                                                                                      // q₀ = Σ west·R_n
    const X = this.X = Float64Array.from({ length: nx }, (_, i) => (i + 0.5) / nx); this.xc = X.map(x => x * P.L);
    this.A = X.map(x => Math.exp(-(((x - P.x0) / P.Lx) ** 2))); this.gam = X.map(x => P.eps * P.gE * 0.5 * (1 + Math.tanh((x - 0.5) / 0.1)));
    this.box = []; X.forEach((x, i) => { if (x > 0.6 && x < 0.9) this.box.push(i); });
    const A = () => Array.from({ length: N + 2 }, () => new Float64Array(nx)); this.s = A(); this.k = A(); this.w = A(); // [q₀, R₁, R₃, …, T]
    this.tr = Array.from({ length: M }, () => new Float64Array(nx)); this.Fm = Array.from({ length: N + 1 }, () => new Float64Array(nx)); // 응력의 ψ_m 성분(×k), 모드별 강제
    const na = this.na; this.Fa = new Float64Array(na); this.q0 = new Float64Array(na); this.q2 = new Float64Array(na); this.c0 = new Float64Array(na); this.c2 = new Float64Array(na);
    const Mh = Math.ceil(3 * P.Lh / this.dx), w = Float64Array.from({ length: 2 * Mh + 1 }, (_, k) => Math.exp(-(((k - Mh) * this.dx / P.Lh) ** 2))), sw = w.reduce((a, b) => a + b); this.wh = w.map(v => v / sw); this.Tt = new Float64Array(na); // 평활 가중치 w_{−M} … w_M
    this.gx = Float64Array.from({ length: na }, (_, i) => (i + 0.5) * this.dx); // 칸 중심의 동쪽 거리 (경도 0°에서) [m]
    this.f = new Float64Array(nx + 1); this.he = new Float64Array(nx); this.yc = Float64Array.from({ length: 2 * YMAX / DY + 1 }, (_, j) => -YMAX + j * DY); this.psi = Array.from(this.yc, y => hermite(M, y / RE)); this.hist = []; this.log();
  }
  TE(T = this.s.at(-1)) { let a = 0; for (const i of this.box) a += T[i]; return a / this.box.length; }
  /** 초기 바람과 계속 부는 바람 [N/m²] (통계 대기의 모양) */
  kick(t = this.t) { return (t < P.kick ? this.q.tb : 0) + this.q.steady; }
  /** Gill 정상해: 대양 칸의 T [K]를 동서로 평활한 가열 F_a에 대한 400칸(격자를 줄이면 그 배수) 중심의 q₀, q₂. ints면 칸 적분 ∫q dX도 c0, c2에 둔다 (명세 G1, G2)
   *  켈빈파 dq₀/dX + εq₀ = −F는 동쪽으로, 로스비파 dq₂/dX − 3εq₂ = F는 서쪽으로 칸마다 정확히 적분하고 주기 조건으로 시작값을 정한다 */
  solveGill(T, ints = false) {
    const { na, i0, nx, Fa: F, q0, q2, c0, c2, Tt, wh } = this, d = this.dx / LS, M = (wh.length - 1) / 2; Tt.fill(0); for (let i = 0; i < nx; i++) Tt[i0 + i] = T[i];
    for (let c = 0; c < na; c++) { let a = 0; for (let k = -M; k <= M; k++) a += wh[k + M] * Tt[(c - k + na) % na]; F[c] = a; } // F_a,c = Σ w_k T̃_{c−k} (주기)
    for (const [k, out, ci, dir] of [[EPSA, q0, c0, 1], [3 * EPSA, q2, c2, -1]]) {
      const E = Math.exp(-k * d), Eh = Math.exp(-k * d / 2), at = j => dir > 0 ? j : na - 1 - j; let q = 0;
      for (let j = 0; j < na; j++) { const f = F[at(j)] / k; q = (q + f) * E - f; }            // 시작값 0에서 한 바퀴 돈 값
      q /= 1 - Math.exp(-k * d * na);                                                          // 주기 해의 시작값 (서쪽 끝, 로스비파는 동쪽 끝)
      for (let j = 0; j < na; j++) { const c = at(j), f = F[c] / k; out[c] = (q + f) * Eh - f; if (ints) ci[c] = (q + f) * (1 - E) / k - f * d; q = (q + f) * E - f; }
    }
  }
  /** solveGill 뒤 칸 c, 화면의 줄 j에서 무차원 u′ (w = 'u'), v′ ('v'), ε_a p′ + F_aD₀ ('c', 하층 수렴) */
  gillAt(w, c, j) { const { q0, q2, Fa } = this, Y = this.yc[j] / LS, e = Math.exp(-Y * Y / 4); return w === 'v' ? (Fa[c] + 4 * EPSA * q2[c]) * Y * e : w === 'c' ? EPSA * (0.5 * q0[c] * e + 0.5 * q2[c] * (Y * Y + 1) * e) + Fa[c] * e : 0.5 * q0[c] * e + 0.5 * q2[c] * (Y * Y - 3) * e; }
  /** 응력의 ψ_m 성분(×k)과 모드별 강제를 tr, Fm에 채운다 */
  forcing(t, T) {
    const { nx, M, N, tr, Fm, A, kts, n } = this, kb = this.kick(t);
    if (this.gill) { this.solveGill(T); const { q0, q2, i0, kga, kgb } = this, mu = this.q.mu; for (let m = 0; m < M; m++) { const a = mu * kga[m], b = mu * kgb[m], s = kb * kts[m], o = tr[m]; for (let i = 0; i < nx; i++) o[i] = a * q0[i0 + i] + b * q2[i0 + i] + s * A[i]; } }
    else { const amp = this.q.mu * this.TE(T) + kb; for (let m = 0; m < M; m++) { const s = amp * kts[m], o = tr[m]; for (let i = 0; i < nx; i++) o[i] = s * A[i]; } }
    Fm[0].set(tr[0]); for (let j = 0; j < N; j++) { const m = n[j], a = m / (2 * m + 1), b = Math.sqrt(m * (m + 1)) / (2 * m + 1), o = Fm[j + 1], u = tr[m + 1], l = tr[m - 1]; for (let i = 0; i < nx; i++) o[i] = a * u[i] - b * l[i]; }
  }
  /** 적도, 서쪽 해안에서 0.5L(바람 중심)의 바람응력 편차 [N/m²] */
  stress() { const T = this.s.at(-1), i = this.nx / 2; if (!this.gill) return this.q.mu * this.TE(T) + this.kick(); this.solveGill(T); const j = this.i0 + i, a = 0.5 * (this.q0[j - 1] + this.q0[j]), b = 0.5 * (this.q2[j - 1] + this.q2[j]); return this.q.mu * (0.5 * a - 1.5 * b) + this.kick() * 0.5 * (this.A[i - 1] + this.A[i]); }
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
    const [w, e] = this.walls(s), T = s.at(-1), h = this.heq(s), nx = this.nx, r = this.q.r; this.forcing(t, T);
    for (let m = 0; m <= this.N; m++) { this.adv(s[m], this.speed[m], m ? this.east[m - 1] * e : w, k[m]); const F = this.Fm[m], o = k[m], q = s[m]; for (let i = 0; i < nx; i++) o[i] += F[i] - r * q[i]; }
    const kT = k.at(-1); for (let i = 0; i < nx; i++) kT[i] = -P.eps * T[i] + this.gam[i] * P.hs * Math.tanh(h[i] / P.hs);
  }
  step() {
    const { s, k, w, nx } = this, dt = this.q.dt; let a = s;
    for (const [g, at] of [[1 / 3, 0], [1 / 2, 1 / 3], [1, 1 / 2]]) { this.rhs(a, this.t + at * dt, k); for (let m = 0; m < s.length; m++) for (let i = 0; i < nx; i++) w[m][i] = s[m][i] + g * dt * k[m][i]; a = w; }
    this.s = w; this.w = s; this.t += dt; if (this.t >= this.hist.length * 30 * DAY - 1) this.log();
  }
  /** 시간–경도 단면용 기록: 30일마다 적도의 값 */
  log() { this.hist.push({ h: Float32Array.from(this.heq()), T: Float32Array.from(this.s.at(-1)) }); }

  grid() { return { nx: this.na, nz: this.yc.length, xc: this.gx, zc: this.yc }; }
  /** 화면의 값 (적도 한 바퀴 × 남북). 해양 값은 대양 밖에서 NaN.
   *  sst [K], h [m], u, v [m/s] (해류), tau [N/m²], ua, va [m/s] (하층 바람), conv [10⁻⁶ s⁻¹] (하층 수렴), hovT, hovh (시간–경도) */
  field(name) {
    const { nx, na, i0, s, N, psi, n, yc } = this, ny = yc.length, T = s.at(-1), o = new Float32Array(na * ny).fill(NaN), kb = this.kick();
    const put = (fn) => { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o[j * na + i0 + i] = fn(i, j); return o; };
    if (name === 'hovh' || name === 'hovT') { const k = name === 'hovh' ? 'h' : 'T', q = new Float32Array(na * 244).fill(NaN); this.hist.slice(0, 244).forEach((a, j) => q.set(a[k], j * na + i0)); return q; }
    if (name === 'sst') return put((i, j) => T[i] * Math.exp(-((yc[j] / YS) ** 2)));
    const atm = ['tau', 'ua', 'va', 'conv'].includes(name);
    if (atm && !this.gill) { if (name === 'conv') return o; const amp = this.q.mu * this.TE(T) + kb, f = name === 'tau' ? 1 : 1 / P.kappa; return put((i, j) => name === 'va' ? 0 : f * amp * this.A[i] * Math.exp(-((yc[j] / P.Ly) ** 2))); }
    if (atm) { // Gill 정상해 (명세 '대기'). 초기 바람 τ_b는 바람응력에만 넣는다
      this.solveGill(T); const mu = this.q.mu, g = j => kb * Math.exp(-((yc[j] / P.Ly) ** 2));
      if (name === 'tau') return put((i, j) => mu * this.gillAt('u', i0 + i, j) + g(j) * this.A[i]);
      const f = name === 'conv' ? mu / P.kappa / LS * 1e6 : mu / P.kappa, w = name === 'ua' ? 'u' : name === 'va' ? 'v' : 'c';
      for (let j = 0; j < ny; j++) for (let c = 0; c < na; c++) o[j * na + c] = f * this.gillAt(w, c, j);
      return o;
    }
    const amp = name === 'h' ? 0.5 * P.H : 0.5 * P.c, sg = name === 'h' ? 1 : -1; let V = null;
    if (name === 'v') { // R_n 식에서 거꾸로 구한 남북 흐름의 계수
      this.rhs(s, this.t, this.k); V = n.map((m, j) => { const a = RE / (P.c * Math.sqrt(2 * (m + 1))), q = s[j + 1], k = this.k[j + 1], tr = this.tr[m + 1]; return Float64Array.from(q, (v, i) => { const l = Math.max(i - 1, 0), u = Math.min(i + 1, nx - 1); return a * (k[i] + P.c * (q[u] - q[l]) / ((u - l) * this.dx) + this.q.r * v - tr[i]); }); }); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o[j * na + i0 + i] = 0;
    for (let j = 0; j < ny; j++) for (let m = 0; m <= N; m++) {
      const y = psi[j], g = V ? m ? P.c * y[n[m - 1]] : 0 : amp * (m ? y[n[m - 1] + 1] + sg * Math.sqrt((n[m - 1] + 1) / n[m - 1]) * y[n[m - 1] - 1] : y[0]), q = V ? V[m - 1] : s[m]; if (!g) continue;
      for (let i = 0, p = j * na + i0; i < nx; i++, p++) o[p] += g * q[i]; }
    return o;
  }
  move() {} // 편차의 해류만 풀므로 입자의 실제 이동을 나타낼 수 없다
  health() { let m = 0; for (const a of this.s) for (const v of a) m = Math.max(m, Math.abs(v)); return { ok: Number.isFinite(m), cfl: P.c * this.q.dt / this.dx }; }
}
