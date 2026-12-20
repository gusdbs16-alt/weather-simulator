// 산악파: 공통 솔버에 통과류 경계와 흡수층을 더한다. 명세 docs/specs/19-mountain-wave.md
import { Solver, CONST } from '../../core/solver.js';

const H = 3;
export const N = 0.01, TH0 = 288, A = 5000, ZS = 1e4, ZTOP = 24e3, ZD = 12e3, XL = -150e3, XR = 180e3, XD = 50e3, ALPHA = 1 / 300;
export const theta0 = z => TH0 * Math.exp(N * N * z / CONST.g);
/** 시간 간격 [s]: h_m > 1,200 m는 강한 사면풍의 이류 안정성 때문에 2 s (명세 19 '설정') */
export const DT = h => h > 1200 ? 2 : 3;
export const hill = (hm, a = A) => x => { const r = Math.abs(x), t = r <= 90e3 ? 1 : r >= 130e3 ? 0 : Math.cos(Math.PI / 2 * (r - 90e3) / 40e3) ** 2; return hm * a * a / (x * x + a * a) * t; };

/** [a, b]를 등간격 d로 채우고 그 바깥 길이 L을 d에서 최대 dm까지 일정 비율로 넓힌 간격 목록 */
function grow(L, d, dm) {
  const sum = (q, n) => { let s = 0, e = d; for (let i = 0; i < n; i++) { e = Math.min(e * q, dm); s += e; } return s; };
  let n = 1; while (sum(1.1, n) < L) n++;
  let a = 1, b = 1.1; for (let it = 0; it < 80; it++) { const m = 0.5 * (a + b); sum(m, n) < L ? a = m : b = m; }
  const o = []; let e = d; for (let i = 0; i < n; i++) { e = Math.min(e * a, dm); o.push(e); } return o;
}
export function xfaces(dx = 500, ext = 0, a = -40e3, b = 80e3) { // ext: 옆 경계를 더 멀리 두는 거리
  const l = grow(a - XL + ext, dx, 8 * dx), r = grow(XR + ext - b, dx, 8 * dx), f = [a]; for (const e of l) f.unshift(f[0] - e); f[0] = XL - ext;
  const n = Math.round((b - a) / dx); for (let i = 1; i <= n; i++) f.push(a + i * dx); for (const e of r) f.push(f.at(-1) + e); f[f.length - 1] = XR + ext;
  return Float64Array.from(f);
}
export function zfaces(dz = 250) { const f = []; for (let i = 0; i <= Math.round(ZD / dz); i++) f.push(i * dz); for (const e of grow(ZTOP - ZD, dz, 3 * dz)) f.push(f.at(-1) + e); f[f.length - 1] = ZTOP; return Float64Array.from(f); }

export class Flow extends Solver {
  /** p: {U0 [m/s], h [m], S [1/s]}, o: {f: 격자 세분 배수, ext: 옆 경계를 더 멀리 두는 거리 [m], zf} */
  constructor(p, o = {}) {
    const f = o.f || 1, ext = o.ext || 0;
    super({ xf: xfaces(500 / f, ext), zf: o.zf || zfaces(250 / f), dt: o.dt || DT(p.h) / f, ns: 4, K: 0, theta0, terrain: hill(p.h), ubar: z => p.U0 + p.S * Math.min(Math.max(z, 0), ZS) });
    const { nx, nz, NX, U, Rb, zc, xf, zf, cfg } = this;
    this.ub = Float64Array.from(zc, (z, c) => cfg.ubar(0.5 * (z + (c % NX ? zc[c - 1] : z)))); // u점의 기본장 바람
    for (let k = 0; k < nz; k++) for (let i = 0; i <= nx; i++) { const c = this.id(i, k); U[c] = 0.5 * (Rb[c] + Rb[c - 1]) * this.ub[c]; }
    const sp = (x, z) => { const s = v => v <= 0 ? 0 : 0.5 * (1 - Math.cos(Math.PI * Math.min(v, 1))); return ALPHA * Math.max(s((z - ZD) / (ZTOP - ZD)), s((XL - ext + XD - x) / XD), s((x - XR - ext + XD) / XD)); };
    const al = this.al = { u: new Float64Array(this.N), w: new Float64Array(this.N), s: new Float64Array(this.N) };
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); al.u[c] = sp(xf[i], zc[c]); al.w[c] = sp(this.xc[i + H], zf[k]); al.s[c] = sp(this.xc[i + H], zc[c]); }
    this.ready = true; this._prim();
  }

  /** 옆면 질량 플럭스를 기본장 값으로 고정한다. 공통 솔버가 지형 플럭스를 구하기 직전에 부르는 자리를 쓴다 */
  _slope(Uf, S) {
    if (this.ready && Uf === this.Uf) {
      const { nx, nz, NX, U, u, ub, Rb, Xu } = this;
      for (let k = 0; k < nz; k++) for (const i of [0, nx]) {
        const c = this.id(i, k); U[c] = 0.5 * (Rb[c] + Rb[c - 1]) * ub[c]; Uf[c] = U[c] / Xu[i + H]; u[c] = ub[c];
        for (let m = 1; m <= H; m++) { const e = i ? c + m : c - m; u[e] = ub[c]; }
      }
      for (let m = 0; m < H; m++) for (let j = 0; j < NX; j++) { u[(H - 1 - m) * NX + j] = u[(H + m) * NX + j]; u[(H + nz + m) * NX + j] = u[(H + nz - 1 - m) * NX + j]; }
    }
    super._slope(Uf, S);
  }

  _prim() {
    super._prim(); if (!this.ready) return;
    const { nx, NX, NZ, th, w } = this;
    for (let k = 0; k < NZ; k++) { const a = k * NX + H; for (let m = 1; m <= H; m++) { th[a - m] = 0; w[a - m] = 0; } for (let m = 0; m <= H; m++) { th[a + nx + m] = 0; w[a + nx + m] = 0; } }
  }

  step() {
    super.step();
    const { nx, nz, R, T, U, W, thb, ub, al, cfg: { dt } } = this;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), a = dt * al.s[c], b = dt * al.u[c], d = dt * al.w[c];
      if (a) T[c] = R[c] * (T[c] / R[c] + a * thb[c]) / (1 + a);
      if (b && i) U[c] = (U[c] + b * 0.5 * (R[c] + R[c - 1]) * ub[c]) / (1 + b);
      if (d && k) W[c] /= 1 + d;
    }
    this._prim();
  }

  /** (x, z)에서 가장 아래 셀까지 포함한 기둥 보간. q: 셀 중심 값 함수 */
  sample(q, xs, zs) {
    const { nx, nz, xc } = this, o = new Float64Array(xs.length * zs.length); let i = 0;
    xs.forEach((x, n) => {
      while (i < nx - 2 && xc[i + 1 + H] < x) i++; while (i > 0 && xc[i + H] > x) i--;
      const a = (x - xc[i + H]) / (xc[i + 1 + H] - xc[i + H]), col = j => { let k = 0; return zs.map(z => { while (k < nz - 2 && this.zc[this.id(j, k + 1)] < z) k++; const c = this.id(j, k), d = c + this.NX, b = Math.max((z - this.zc[c]) / (this.zc[d] - this.zc[c]), 0); return (1 - b) * q(c) + b * q(d); }); };
      const l = col(i), r = col(i + 1); zs.forEach((_, m) => { o[m * xs.length + n] = (1 - a) * l[m] + a * r[m]; });
    });
    return o;
  }
  q(name) { const { u, w, th, thb, NX, cfg } = this; return { u: c => 0.5 * (u[c] + u[c + 1]), w: c => 0.5 * (w[c] + w[c + NX]), th: c => th[c], theta: c => th[c] + thb[c], up: c => 0.5 * (u[c] + u[c + 1]) - cfg.ubar(this.zc[c]) }[name]; }

  /** 고도 z에서 −40~80 km의 운동량 플럭스 ∫ρ̄u′w dx [N/m] */
  flux(z) {
    const xs = Array.from({ length: 241 }, (_, i) => -40e3 + 500 * i), u = this.sample(this.q('up'), xs, [z]), w = this.sample(this.q('w'), xs, [z]), r = this.sample(c => this.rhob[c], xs, [z]);
    let s = 0; for (let i = 0; i < 241; i++) s += (i && i < 240 ? 1 : 0.5) * r[i] * u[i] * w[i] * 500; return s;
  }
  /** 지상 125 m 최대 풍속과 위치 (풍하측 0~40 km) */
  surface() { let m = -Infinity, x = 0; for (let i = 0; i < this.nx; i++) { const X = this.xc[i + H]; if (X < 0 || X > 40e3) continue; const c = this.id(i, 0), d = c + this.NX, g = this.cfg.terrain(X) + 125, b = Math.max((g - this.zc[c]) / (this.zc[d] - this.zc[c]), 0), v = (1 - b) * this.q('u')(c) + b * this.q('u')(d); if (v > m) { m = v; x = X; } } return { umax: m, x }; }
  /** 고도 z0~z1, −30~60 km의 최소 ∂θ/∂z [K/m] */
  overturn(z0 = 1e3, z1 = 6e3) { let m = Infinity; const t = this.q('theta'); for (let k = 0; k < this.nz - 1; k++) for (let i = 0; i < this.nx; i++) { const X = this.xc[i + H], c = this.id(i, k), d = c + this.NX, z = 0.5 * (this.zc[c] + this.zc[d]); if (X < -30e3 || X > 60e3 || z < z0 || z > z1) continue; m = Math.min(m, (t(d) - t(c)) / (this.zc[d] - this.zc[c])); } return m; }
}
/** 물뜀 진단 (명세 19 '물뜀 진단'). th: 온위 [K], 규칙 격자 JX × JZ (z 우선이 아닌 행 = 높이), ground: JX의 지면 높이 [m]
 *  → {zmin, xmin, xJ (없으면 null), jump} [m] */
export const JX = Array.from({ length: 141 }, (_, i) => 500 * i), JZ = Array.from({ length: 49 }, (_, k) => 125 * k);
export function jump(th, ground, xs = JX, zs = JZ) {
  const tj = theta0(3000), nx = xs.length, zj = xs.map((_, i) => {
    let prev = null;
    for (let k = 0; k < zs.length; k++) { if (zs[k] < ground[i] + 125) continue; const v = th[k * nx + i];
      if (v >= tj) return prev === null ? zs[k] : prev.z + (tj - prev.v) / (v - prev.v) * (zs[k] - prev.z); prev = { z: zs[k], v }; }
    return NaN;
  });
  let im = -1; zj.forEach((z, i) => { if (!Number.isNaN(z) && (im < 0 || z < zj[im])) im = i; });
  const zmin = zj[im], half = 0.5 * (zmin + 3000); let xJ = null;
  for (let i = im + 1; i < nx; i++) if (zj[i] >= half) { xJ = xs[i]; break; }
  return { zmin, xmin: xs[im], xJ, jump: zmin <= 1500 && xJ !== null, zj };
}
export const M0 = p => -Math.PI / 4 * 1e5 / (CONST.Rd * TH0) * N * p.U0 * p.h * p.h;
