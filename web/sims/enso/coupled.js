// 엘니뇨·라니냐: 실제 해안선의 1.5층 해양(적도 β평면, 장파 근사 없음) + 해수면 온도 + 대기(통계 대기 또는 Gill 대기).
// 명세 docs/specs/09b-enso-coast.md. 단위 SI. 대기의 식과 상수는 physics.js(명세 09)와 같다
import { P, DAY, BETA, NA, I0, NX, DXA, RE, LS, EPSA } from './physics.js';
import * as B from './basin.js';
const G1 = P.c * P.c / P.H, KR = 1 / (P.rho * P.H), YS = 5e5, YSP = 4.45e6, MA = 8e5; // g′ [m/s²], 1/(ρ₀H), γ의 남북 폭, 감쇠층이 시작하는 |y|, A_x를 주는 거리 [m]
export const AY = 50, AX = BETA * DXA ** 3;                                            // 점성 [m²/s] (명세 '해양')
export const MUS = 0.0205, MUG = 0.00637; // 기준 결합 세기 [N/m²/K]: 작은 진폭의 성장률이 0.30/년 (명세 '기준 결합 세기', tests/enso.mjs의 calibrate)
/** 바다 칸(1/0)과 닫힌 면. n: 칸을 나누는 배수 (C8). 줄의 높이 [m] */
export function basin(n = 1) {
  const nx = NA * n, dy = Float64Array.from(B.dy.flatMap(h => Array(n).fill(h * 1e3 / n))), ny = dy.length, sea = new Uint8Array(nx * ny), cu = new Set(B.cu), cv = new Set(B.cv), shutU = new Uint8Array(nx * ny), shutV = new Uint8Array(nx * ny);
  for (let J = 0; J < ny / n; J++) { let I = 0; B.sea[J].forEach((len, k) => { for (const e = I + len; I < e; I++) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const p = (J * n + a) * nx + I * n + b; sea[p] = k & 1; if (b === n - 1 && cu.has(J * NA + I)) shutU[p] = 1; if (a === n - 1 && cv.has(J * NA + I)) shutV[p] = 1; } }); }
  return { nx, ny, dy, sea, shutU, shutV, n };
}
/** 검증 구성 R: 09의 직사각형 대양 (곧은 벽). dy를 주면 그 줄을 쓴다 */
export function box(dy = Float64Array.from(B.dy, h => h * 1e3)) { const nx = NA, ny = dy.length, sea = new Uint8Array(nx * ny); for (let j = 0; j < ny; j++) sea.fill(1, j * nx + I0, j * nx + I0 + NX); return { nx, ny, dy, sea, shutU: new Uint8Array(nx * ny), shutV: new Uint8Array(nx * ny), n: 1, rect: true }; }

export class Coupled {
  /** o: { atm 'stat'|'gill', mu [N/m²/K], tb [N/m²], steady [N/m²], dt [s], r, ay, ax (점성의 배수), sponge (감쇠층의 배수), map (basin()), shift 동쪽으로 옮긴 칸 수 (C13), line (T를 적도의 h로만 구함: 구성 R), ty (τ_y를 씀) } */
  constructor(o = {}) {
    const m = o.map ?? basin(), q = this.q = { atm: 'gill', mu: 0, tb: 0, steady: 0, dt: 7200 / m.n, r: P.r, ay: AY, ax: 1, sponge: 1, shift: 0, line: !!m.rect, ty: !m.rect, ...o }, { nx, ny } = m, N = nx * ny;
    Object.assign(this, { nx, ny, N, t: 0, k: 0, gill: q.atm === 'gill', dy: m.dy, dx: DXA / m.n }); this.cfg = { dt: q.dt };
    const S = q.shift, at = (a, p) => { const j = Math.floor(p / nx), i = p - j * nx; return a[j * nx + (i - S + nx) % nx]; }, sea = this.sea = Uint8Array.from({ length: N }, (_, p) => at(m.sea, p)), E = p => p % nx === nx - 1 ? p + 1 - nx : p + 1;
    // 남북 좌표: yf[j] 줄 j의 북쪽 면, yc 중심, dn 면 j+½의 간격
    const dy = m.dy, yb = -dy.reduce((a, b) => a + b) / 2, yf = this.yf = new Float64Array(ny), yc = this.yc = new Float64Array(ny), dn = this.dn = new Float64Array(ny); let y = yb; for (let j = 0; j < ny; j++) { yc[j] = y + dy[j] / 2; y += dy[j]; yf[j] = Math.abs(y) < 1e-3 ? 0 : y; dn[j] = j < ny - 1 ? (dy[j] + dy[j + 1]) / 2 : dy[j]; }
    const mu = this.mu = new Float64Array(N), mv = this.mv = new Float64Array(N); for (let p = 0; p < N; p++) { mu[p] = sea[p] && sea[E(p)] && !at(m.shutU, p) ? 1 : 0; mv[p] = p < N - nx && sea[p] && sea[p + nx] && !at(m.shutV, p) ? 1 : 0; }
    const X = this.X = Float64Array.from({ length: nx }, (_, i) => ((((i - S) % nx + nx) % nx) / m.n + 0.5 / m.n - I0) / NX); this.xf = X.map(x => x + 0.5 / m.n / NX); // 서쪽 123.3°E에서 잰 거리 / L (칸 중심, 동쪽 면)
    this.pac = m.rect ? sea : this.pacific(yc);
    // 동서 점성: 서쪽으로 가장 가까운 벽까지의 거리 (칸 모서리, 남북 두 줄 가운데 작은 값)
    const D = new Float64Array(N); for (let j = 0; j < ny; j++) { let d = Infinity; for (let i = 0; i < 2 * nx; i++) { const p = j * nx + i % nx; d = mu[p] ? d + this.dx : 0; if (i >= nx) D[p] = d; } } // 면 p의 서쪽 벽까지의 거리
    this.ac = new Float64Array(N); for (let p = 0; p < N - nx; p++) if (mu[p] && mu[p + nx] && mv[p] && mv[E(p)]) this.ac[p] = q.ax * AX * Math.max(0, 1 - Math.min(D[p], D[p + nx]) / MA) / this.dx ** 2;
    this.bu = new Float64Array(N); for (let p = 0; p < N - nx; p++) if (mu[p] && mu[p + nx] && mv[p] && mv[E(p)]) this.bu[p] = q.ay / dn[Math.floor(p / nx)];
    this.bv = Float64Array.from(dy, h => q.ay / h); const la = []; for (let p = 0; p < N; p++) if (this.ac[p]) la.push(p, E(p)); this.la = Int32Array.from(la); // 동서 점성이 있는 모서리
    const rj = this.rj = Float64Array.from(yc, y => q.r + q.sponge * Math.max(0, Math.abs(y) - YSP) / (yc[ny - 1] - YSP) / (5 * DAY)); this.rn = Float64Array.from(yf, y => q.r + q.sponge * Math.max(0, Math.abs(y) - YSP) / (yc[ny - 1] - YSP) / (5 * DAY));
    const F = () => new Float64Array(N); this.u = F(); this.v = F(); this.h = F(); this.T = F(); this.du = F(); this.dv = F();
    // 바람: 동서 벡터 (면) × 남북 벡터
    const g = y => Math.exp(-((y / P.Ly) ** 2)), e = y => Math.exp(-((y / LS) ** 2) / 4); this.tk = Float64Array.from(yc, g); this.w0 = Float64Array.from(yc, y => 0.5 * e(y)); this.w2 = Float64Array.from(yc, y => 0.5 * ((y / LS) ** 2 - 3) * e(y)); this.wv = Float64Array.from(yf, y => 0.5 * (y / LS) * e(y));
    this.A = this.xf.map(x => Math.exp(-(((x - P.x0) / P.Lx) ** 2))); this.pu = new Uint8Array(N); for (let p = 0; p < N; p++) this.pu[p] = this.pac[p] && this.pac[E(p)] ? 1 : 0;
    // 해수면 온도: γ(x, y), 적도 줄 (|y| ≤ 200 km)
    this.eq = [...yc.keys()].filter(j => Math.abs(yc[j]) <= P.yav); const ge = Float64Array.from(yc, y => Math.exp(-((y / YS) ** 2))); let a = 0, b = 0; for (const j of this.eq) { a += ge[j] * dy[j]; b += dy[j]; } this.ge = ge.map(v => q.line ? 1 : v / (a / b)); this.heqH = b;
    this.gx = X.map(x => P.eps * P.gE * 0.5 * (1 + Math.tanh((x - 0.5) / 0.1))); this.box = []; X.forEach((x, i) => { if (x > 0.6 && x < 0.9) this.box.push(i); });
    const f = () => new Float64Array(nx); for (const k of ['Fa', 'q0', 'q2', 'Tt', 'he', 'Tl', 'sx', 's2', 'sv']) this[k] = f(); const Mh = Math.ceil(3 * P.Lh / this.dx), w = Float64Array.from({ length: 2 * Mh + 1 }, (_, k) => Math.exp(-(((k - Mh) * this.dx / P.Lh) ** 2))), sw = w.reduce((a, b) => a + b); this.wh = w.map(v => v / sw);
    this.spans(); this.hist = [];
  }
  /** 태평양의 바다 칸: 동태평양 적도(x = 0.8L)에서 열린 면으로 번진다 (명세 '태평양의 정의') */
  pacific(yc) {
    const { nx, ny, mu, mv, X } = this, o = new Uint8Array(this.N), jn = [...yc.keys()].find(j => yc[j] > 0), i0 = X.findIndex(x => Math.abs(x - 0.8) < 0.51 * this.dx / P.L), lim = (147 / 0.9 - I0) / NX, S = -8.5 * Math.PI / 180 * 6.371e6; const ok = p => X[p % nx] > (yc[Math.floor(p / nx)] > S ? 0 : lim) && X[p % nx] < (292 / 0.9 - I0) / NX;
    const st = [jn * nx + i0]; o[st[0]] = 1; while (st.length) { const p = st.pop(), i = p % nx, e = i === nx - 1 ? p + 1 - nx : p + 1, w = i ? p - 1 : p - 1 + nx; for (const [c, open] of [[e, mu[p]], [w, mu[w]], [p + nx, mv[p]], [p - nx, p >= nx && mv[p - nx]]]) if (open && !o[c] && ok(c)) { o[c] = 1; st.push(c); } } return o;
  }
  /** 줄마다 바다가 이어지는 구간 (육지를 건너뛰어 빠르게 한다) */
  spans() { const { nx, ny, sea, pac } = this, f = (m, js) => { const o = []; for (const j of js) for (let i = 0; i < nx; i++) if (m[j * nx + i]) { const a = i; while (i < nx && m[j * nx + i]) i++; o.push(j, a, i); } return Int32Array.from(o); }, all = [...Array(ny).keys()]; this.so = f(sea, all); this.sT = f(pac, all); }

  /** 칸 열마다 적도(|y| ≤ 200 km)의 넓이 평균. zero: 바다가 아닌 칸을 0으로 세고, 아니면 바다 칸만 평균한다 */
  eqMean(a, out, zero) { const { nx, eq, dy, sea } = this; out.fill(0); for (let i = 0; i < nx; i++) { let s = 0, w = 0; for (const j of eq) { const p = j * nx + i; if (sea[p]) { s += a[p] * dy[j]; w += dy[j]; } } out[i] = s / (zero ? this.heqH : w || 1); } return out; }
  heq() { return this.eqMean(this.h, this.he, false); }
  TE() { const { q, box, Tl } = this; if (q.line) { let a = 0; for (const i of box) a += Tl[i]; return a / box.length; } let s = 0, w = 0; for (const j of this.eq) for (const i of box) { const p = j * this.nx + i; if (this.sea[p]) { s += this.T[p] * this.dy[j]; w += this.dy[j]; } } return s / w; }
  kick(t = this.t) { return (t < P.kick - 1 ? this.q.tb : 0) + this.q.steady; }
  /** Gill 정상해의 q₀, q₂ (칸 중심). Tt: 적도의 T [K] (physics.js의 solveGill과 같은 식) */
  solveGill() {
    const { nx: na, Fa: F, q0, q2, Tt, wh } = this, d = this.dx / LS, M = (wh.length - 1) / 2;
    for (let c = 0; c < na; c++) { let a = 0; for (let k = -M; k <= M; k++) { let s = c - k; if (s < 0) s += na; else if (s >= na) s -= na; a += wh[k + M] * Tt[s]; } F[c] = a; }
    for (let g = 0; g < 2; g++) { const k = g ? 3 * EPSA : EPSA, out = g ? q2 : q0, E = Math.exp(-k * d), Eh = Math.exp(-k * d / 2); let q = 0; for (let j = 0; j < na; j++) { const f = F[g ? na - 1 - j : j] / k; q = (q + f) * E - f; } q /= 1 - Math.exp(-k * d * na); for (let j = 0; j < na; j++) { const c = g ? na - 1 - j : j, f = F[c] / k; out[c] = (q + f) * Eh - f; q = (q + f) * E - f; } }
  }
  /** 바람응력의 동서 벡터: τ_x/(ρ₀H) = sx·w0 + s2·w2 (Gill) + kick (태평양), τ_y/(ρ₀H) = sv·wv */
  wind() {
    const { nx, sx, s2, sv, q0, q2, Fa, A } = this, mu = this.q.mu; const kb = this.kick();
    if (this.gill) { if (this.q.line) this.Tt.set(this.Tl); else this.eqMean(this.T, this.Tt, true); this.solveGill(); const a = mu * KR; for (let i = 0; i < nx; i++) { const e = i === nx - 1 ? 0 : i + 1; sx[i] = 0.5 * a * (q0[i] + q0[e]); s2[i] = 0.5 * a * (q2[i] + q2[e]); sv[i] = this.q.ty ? a * (Fa[i] + 4 * EPSA * q2[i]) : 0; } this.amp = kb * KR; }
    else this.amp = (mu * this.TE() + kb) * KR;
  }
  step() {
    const { nx, q, so, sT, u, v, h, T, dy } = this, dt = q.dt; this.wind(); this.old();
    if (this.k % 2 === 0) { this.stepU(); this.stepV(); } else { this.stepV(); this.stepU(); }
    const H = P.H * dt, cx = H / this.dx;
    for (let s = 0; s < so.length; s += 3) {
      const j = so[s], o = j * nx, a = o + so[s + 1], b = o + so[s + 2], cy = H / dy[j], k = 1 - dt * this.rj[j]; let uw = u[a === o ? o + nx - 1 : a - 1];
      if (j) for (let p = a; p < b; p++) { const ue = u[p]; h[p] = k * h[p] - cx * (ue - uw) - cy * (v[p] - v[p - nx]); uw = ue; }
      else for (let p = a; p < b; p++) { const ue = u[p]; h[p] = k * h[p] - cx * (ue - uw) - cy * v[p]; uw = ue; }
    }
    const kT = 1 - dt * P.eps, { gx, ge } = this, ih = 1 / P.hs;
    if (q.line) { const he = this.heq(), Tl = this.Tl; for (let i = 0; i < nx; i++) Tl[i] = kT * Tl[i] + dt * (this.sea[this.eq[0] * nx + i] ? gx[i] : 0) * P.hs * Math.tanh(he[i] / P.hs); }
    else for (let s = 0; s < sT.length; s += 3) { const j = sT[s], o = j * nx, c = dt * ge[j] * P.hs; for (let p = o + sT[s + 1], b = o + sT[s + 2], i = sT[s + 1]; p < b; p++, i++) T[p] = kT * T[p] + c * gx[i] * Math.tanh(h[p] * ih); }
    this.t += dt; this.k++;
  }
  /** 앞 단계의 값으로 구하는 항 du, dv: 감쇠, 바람, 남북 점성(모든 칸)과 동서 점성(서쪽 해안 가까운 모서리의 목록) */
  old() {
    const { nx, ny, u, v, du, dv, ac, bu, bv, dy, dn, rj, rn, so, sx, s2, sv, w0, w2, wv, tk, A, pu, amp, la } = this;
    for (let s = 0; s < so.length; s += 3) {
      const j = so[s]; if (!j || j === ny - 1) { this.edge(j, so[s + 1], so[s + 2]); continue; }
      const o = j * nx, a = o + so[s + 1], b = o + so[s + 2], iy = 1 / dy[j], aw = w0[j], bw = w2[j], cw = wv[j], r = rj[j], cN = bv[j + 1] / dn[j], cS = bv[j] / dn[j], c0 = rn[j] + cN + cS;
      for (let p = a, i = a - o; p < b; p++, i++) {
        const x = u[p], n = bu[p] * iy, m = bu[p - nx] * iy;
        du[p] = sx[i] * aw + s2[i] * bw + n * u[p + nx] + m * u[p - nx] - (r + n + m) * x;
        dv[p] = sv[i] * cw + cN * v[p + nx] + cS * v[p - nx] - c0 * v[p];
      }
    }
    for (let k = 0; k < la.length; k += 2) { const p = la[k], e = la[k + 1], f = ac[p] * (v[e] - v[p]); dv[p] += f; dv[e] -= f; }
    if (amp) for (let s = 0; s < so.length; s += 3) { const o = so[s] * nx, kw = amp * tk[so[s]]; for (let i = so[s + 1]; i < so[s + 2]; i++) du[o + i] += kw * A[i] * pu[o + i]; }
  }
  /** 남북 끝 줄의 du, dv */
  edge(j, a, b) { const { nx, ny, u, v, du, dv, bu, bv, dy, dn, rj, rn, sx, s2, sv, w0, w2, wv } = this, o = j * nx, up = j < ny - 1; for (let i = a; i < b; i++) { const p = o + i; du[p] = sx[i] * w0[j] + s2[i] * w2[j] - rj[j] * u[p] + (up ? bu[p] * (u[p + nx] - u[p]) : 0) / dy[j] - (j ? bu[p - nx] * (u[p] - u[p - nx]) : 0) / dy[j]; dv[p] = up ? sv[i] * wv[j] - rn[j] * v[p] + (bv[j + 1] * (v[p + nx] - v[p]) - bv[j] * (v[p] - (j ? v[p - nx] : 0))) / dn[j] : 0; } }
  stepU() {
    const { nx, so, u, v, h, du, mu, yf } = this, dt = this.q.dt, g = G1 / this.dx * dt;
    for (let s = 0; s < so.length; s += 3) {
      const j = so[s], o = j * nx, a = o + so[s + 1], b = o + so[s + 2], fN = 0.25 * dt * BETA * yf[j], fS = j ? 0.25 * dt * BETA * yf[j - 1] : 0, l = o + nx - 1, m = b > l ? l : b; let hp = h[a], vN = v[a], vS = j ? v[a - nx] : 0;
      for (let p = a; p < m; p++) { const he = h[p + 1], n = v[p + 1], z = j ? v[p + 1 - nx] : 0; if (mu[p]) u[p] += fN * (vN + n) + fS * (vS + z) - g * (he - hp) + dt * du[p]; hp = he; vN = n; vS = z; }
      if (b > l && mu[l]) u[l] += fN * (v[l] + v[o]) + (j ? fS * (v[l - nx] + v[o - nx]) : 0) - g * (h[o] - h[l]) + dt * du[l];
    }
  }
  stepV() {
    const { nx, ny, so, u, v, h, dv, mv, yf, dy, dn } = this, dt = this.q.dt;
    for (let s = 0; s < so.length; s += 3) {
      const j = so[s]; if (j === ny - 1) continue; const o = j * nx, a = o + so[s + 1], b = o + so[s + 2], f = 0.25 * dt * BETA * yf[j] / dn[j], f0 = f * dy[j], f1 = f * dy[j + 1], g = G1 / dn[j] * dt, w = a === o ? o + nx - 1 : a - 1; let u0 = u[w], u1 = u[w + nx];
      for (let p = a; p < b; p++) { const x = u[p], y = u[p + nx]; if (mv[p]) v[p] += dt * dv[p] - f0 * (u0 + x) - f1 * (u1 + y) - g * (h[p + nx] - h[p]); u0 = x; u1 = y; }
    }
  }
  /** ½ρ₀HΣ(u² + v²) + ½ρ₀g′Σh² [J] */
  energy() { const { nx, N, u, v, h, dy, dn, dx } = this; let k = 0, e = 0; for (let p = 0; p < N; p++) { const j = Math.floor(p / nx); k += u[p] * u[p] * dy[j] + v[p] * v[p] * dn[j]; e += h[p] * h[p] * dy[j]; } return 0.5 * P.rho * dx * (P.H * k + G1 * e); }
}
