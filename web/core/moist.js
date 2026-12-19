// 습윤 공통 솔버: 건조 솔버(solver.js)를 상속해 물, 응결, 강수, 난류, 해면 플럭스, 복사 완화, 흡수층을 더한다.
// 명세 docs/specs/12-moist.md. solver.js는 고치지 않으므로 건조 탭의 결과는 바뀌지 않는다.
//
// 예측 변수  R(건조 공기 질량), T = R·θ_m (θ_m = θ(1 + q_v R_v/R_d)), U, W, M = R·m (m = r v + f r²/2), Q_x = R·q_x
// 상태방정식 p = ρ_d (R_d + R_v q_v) T_abs  ⇔  p = p₀ (R_d ρ_d θ_m / p₀)^(c_p/c_v)  (건조 솔버의 기압 식과 같은 꼴)
// 미세물리와 포화 조정은 CM1 r22.0 (kessler.F, mp_driver.F)의 식을 옮긴 것이다.
import { Solver, CONST, fWall } from './solver.js';

const H = 3;
const f5 = (q, c, s, v) => fWall(q, c, s, v, 99); // 5차 풍상 면 값
export const MC = (() => {
  const Rv = 461.5, cpv = 1870, cpl = 4190, xlv = 2.501e6;
  return { Rv, cpv, cvv: cpv - Rv, cpl, lv1: xlv + (cpl - cpv) * 273.15, lv2: cpl - cpv, eps: CONST.Rd / Rv, er: Rv / CONST.Rd, kap: 0.4 };
})();
/** 포화 수증기압 [Pa] (CM1과 같은 식, 매우 찬 공기에서 p/2로 제한) */
export const esat = (T, p) => Math.min(611.2 * Math.exp(17.67 * (T - 273.15) / (T - 29.65)), 0.5 * p);
/** 포화 혼합비 [kg/kg] */
export const qsat = (p, T) => { const e = esat(T, p); return MC.eps * e / (p - e); };
/** 증발 잠열 L(T) [J/kg] */
export const latent = T => MC.lv1 - MC.lv2 * T;

/**
 * 등적 포화 조정 (CM1 satadj, eqtset=2). rho: 건조 공기 밀도, T: 기온, qv, qc: 수증기와 구름물, ql: c_vml에 넣을 전체 액체수.
 * 조정이 필요 없으면 null. t₁과 c_vml은 조정 전 상태로 한 번 정한다 (CM1과 같음).
 */
export function satadj(rho, T, qv, qc, ql) {
  const { Rv, cvv, cpl } = MC, Rd = CONST.Rd;
  let p = rho * (Rd + Rv * qv) * T, qs = qsat(p, T);
  if (!(qc > 1e-12 || qv > qs)) return null;
  const t1 = (latent(T) - Rv * T) / (CONST.cv + cvv * qv + cpl * ql), d1 = t1 * 17.67 * 243.5;
  let last = T;
  for (let n = 0; n < 100; n++) {
    let dq = (qs - qv) / (1 + d1 * qs / ((T - 29.65) * (T - 29.65)));
    dq = Math.min(dq, qc); if (qv + dq < 1e-20) dq = 1e-20 - qv;
    qv += dq; qc -= dq; T -= dq * t1; p = rho * (Rd + Rv * qv) * T;
    if (Math.abs(T - last) <= 1e-6) break;
    last = T; qs = qsat(p, T);
  }
  return { T, qv, qc };
}

/** Kessler 과정률 [1/s] (CM1 kessler). 증발은 E·Δt ≤ q_r, q_v + E·Δt ≤ q_s로 제한하기 전의 값 */
export function kesslerRates(rho, p, T, qv, qc, qr) {
  const A = qc > 0 ? Math.max(1e-3 * (qc - 1e-3), 0) : 0;
  const C = qc > 0 && qr > 0 ? 2.2 * qc * Math.pow(qr, 0.875) : 0;
  let E = 0, qs = 0;
  if (qr > 0) {
    qs = qsat(p, T);
    if (qv < qs) { const rq = rho * qr; E = (1.6 + 30.3922 * Math.pow(rq, 0.2046)) * (1 - qv / qs) * Math.pow(rq, 0.525) / ((2.03e4 + 9.584e6 / (qs * p)) * rho); }
  }
  return { A, C, E, qs };
}
/** 빗방울 낙하 속도 [m/s] (CM1 k_fallout) */
export const vRain = (rho, qr) => qr > 1e-12 ? 14.34 * Math.pow(rho * qr, 0.1346) * Math.sqrt(1.15 / rho) : 0;

/** Kessler 한 스텝 (변환과 증발 냉각, 등적). 새 { T, qv, qc, qr } */
export function kessler(dt, rho, p, T, qv, qc, qr) {
  const { A, C, E, qs } = kesslerRates(rho, p, T, qv, qc, qr);
  let ar = A * dt, cr = C * dt, er = E * dt;
  if (er > 0) { er = Math.min(er, qr); if (qv + er > qs) er = qs - qv; }
  if (ar + cr > qc) { const s = ar + cr; ar = qc * ar / s; cr = qc * cr / s; }
  qv += er; qc -= ar + cr; qr += ar + cr - er;
  if (er > 0) T -= er * (latent(T) - MC.Rv * T) / (CONST.cv + MC.cvv * qv + MC.cpl * (qc + qr));
  return { T, qv, qc, qr };
}

/** 해면 벌크식 (CM1 cecd=1). za: 최하층 높이, s1: 최하층 풍속. 반환 u*, s₁₀, H [K m/s], E [m/s] */
/** 포화 N_m² 식을 쓰는 구름물 문턱 [kg/kg] (CM1 r22.0 turb.F calcnm의 nmsat) */
export const NMSAT = 1e-10;

export function surfaceFlux({ cd, ck, sst }, za, s1, th1, qv1, ps) {
  const k = MC.kap, z0 = 10 / (Math.exp(k / Math.sqrt(cd)) - 1), L = Math.log((za + z0) / z0);
  const ust = k * s1 / L, s10 = s1 * Math.log((10 + z0) / z0) / L;
  const pis = Math.pow(ps / CONST.p0, CONST.Rd / CONST.cp);
  return { ust, s10, z0, H: ck * s10 * (sst / pis - th1), E: ck * s10 * (qsat(ps, sst) - qv1) };
}

export class MoistSolver extends Solver {
  /**
   * cfg (건조 솔버의 설정에 더해):
   *   water    물 변수 이름 ['v','l'] (RE87) 또는 ['v','c','r'] (Kessler). 없으면 건조
   *   qv0, ql0 기본장 q_v(z), q_l(z) [kg/kg] (q_l은 구름물로 넣는다)
   *   u0       기본장 수평 바람 u(z) [m/s] (x–z)
   *   micro    're87' | 'kessler' | null,  vt: RE87 낙하 속도 [m/s],  adjust: 포화 조정 (기본 true)
   *   turb     { kind: 'smag'|'aniso'|'const', lh, linf, K, Pr, form }  (없으면 난류 없음). smag의 form: 'cm1'은 K를 w면에 둔다 (CM1 turbsmag, x–z만)
   *            form ('aniso'만): 'tensor'(기본, 셀 중심의 변형률 텐서) | 'cm1' (CM1 r22.0 turb.F의 이산화, 명세 12 'CM1 꼴')
   *            진단용으로 { dh, kv, kh, zz, rr } 가운데 켤 항목만 true로 둔 객체도 받는다
   *   surface  { sst [K], cd, ck } (없으면 해면 플럭스 없음),  f: 전향력 매개변수 [1/s] (축대칭)
   *   rterm    { tau [s], cap [K] },  damp: { zd [m], xd [m] (이 반지름·x 바깥), alpha [1/s] }
   *   gammaFix 습윤 비열비 보정 (기본 true)
   */
  constructor(cfg) {
    const water = cfg.water || [];
    super({ ...cfg, K: 0, swirl: cfg.swirl || (cfg.geom === 'cyl' && !!cfg.f) });
    const c = this.cfg; c.water = water; c.adjust = c.adjust !== false; c.gammaFix = c.gammaFix !== false;
    const A = () => new Float64Array(this.N);
    this.nq = water.length;
    this.iv = water.indexOf('v'); this.ic = Math.max(water.indexOf('c'), water.indexOf('l')); this.ir = water.indexOf('r');
    this.Q = water.map(A); this.Q0 = water.map(A); this.qx = water.map(A); this.tQ = water.map(A);
    for (const n of ['Qt', 'Qtb', 'tU', 'tW', 'tM', 'tT', 'tTh', 'Ufo', 'Omo', 'Kh', 'Kv', 'S13', 'S12', 'Vz', 'N2', 'thd', 'xq', 'Kvf', 'Dhc']) this[n] = A();
    this.rain = new Float64Array(this.nx); this.evap = 0; this.rainTotal = 0; this.fixed = 0; this.Kmax = 0;
    this.sfc = { tx: new Float64Array(this.nx), tt: new Float64Array(this.nx), H: new Float64Array(this.nx), E: new Float64Array(this.nx), rho: new Float64Array(this.nx) };
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const cc = this.id(i, k), z = this.zc[cc];
      if (this.nq) { this.Q[this.iv][cc] = this.Rb[cc] * this.qvb[cc]; if (this.ic >= 0) this.Q[this.ic][cc] = this.Rb[cc] * this.qlb[cc]; }
      if (c.u0) this.U[cc] = 0.5 * (this.R[cc] + this.R[cc - 1]) * c.u0(z);
    }
    if (c.u0) for (let k = 0; k < this.nz; k++) { const a = this.id(0, k); if (this.per) this.U[a + this.nx] = this.U[a]; else this.U[a] = this.U[a + this.nx] = 0; }
    if (this.cfg.swirl && c.f) for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) { const cc = this.id(i, k), r = this.xc[i + H]; this.M[cc] = this.R[cc] * 0.5 * c.f * r * r; }
    this._sumQ(this.Qtb, true);
    this._prim();
    this.W0tot = this.water();
  }

  /** 기본장: 엑스너 함수는 θ_ρ로 적분하고, 밀도·T는 θ_m으로 만든다 */
  _base() {
    const c = this.cfg, top = this.zf[this.nz];
    const dry = c.theta0, clamp = z => Math.min(Math.max(z, 0), top), th = z => dry(clamp(z));
    const qv = c.qv0 ? z => c.qv0(clamp(z)) : () => 0, ql = c.ql0 ? z => c.ql0(clamp(z)) : () => 0;
    const thm = z => th(z) * (1 + MC.er * qv(z));
    c.theta0 = z => thm(z) / (1 + qv(z) + ql(z));
    super._base();
    c.theta0 = dry;
    const { NX, NZ } = this, { p0, Rd, cv, cp } = CONST;
    if (c.ps) { const ex = this.exner, d = Math.pow(c.ps / p0, Rd / cp) - 1; this.exner = z => ex(z) + d; } // 지면 기압이 p₀가 아닐 때
    this.qvb = new Float64Array(this.N); this.qlb = new Float64Array(this.N); this.thdb = new Float64Array(this.N);
    const refl = z => Math.abs(z) > top ? 2 * top - z : Math.abs(z);
    for (let k = 0; k < NZ; k++) for (let j = 0; j < NX; j++) {
      const cc = k * NX + j, z = this.zc[cc], zr = refl(z), t = thm(zr), pi = this.exner(z);
      this.thb[cc] = t; this.thdb[cc] = th(zr); this.qvb[cc] = qv(zr); this.qlb[cc] = ql(zr);
      this.rhob[cc] = p0 * Math.pow(pi, cv / Rd) / (Rd * t);
      this.Rb[cc] = this.rhob[cc] * this.vol[cc];
      this.pb[cc] = this._pres(this.Rb[cc] * t, this.vol[cc]);
      this.thbu[cc] = thm(0.5 * (zr + (j ? Math.abs(this.zc[cc - 1]) : zr)));
      const zwf = this._zw(j, k - H); this.thbw[cc] = thm(refl(zwf));
    }
  }

  _sumQ(out, base = false) {
    out.fill(0);
    if (base) { for (let c = 0; c < this.N; c++) out[c] = this.Rb[c] * (this.qvb[c] + this.qlb[c]); return; }
    for (const q of this.Q) for (let c = 0; c < this.N; c++) out[c] += q[c];
  }

  /** 물의 혼합비 q = Q/R (헤일로 포함) */
  _qprim() {
    const { nx, nz, R } = this;
    for (let s = 0; s < this.nq; s++) {
      const q = this.qx[s], Q = this.Q[s];
      for (let k = 0; k < nz; k++) { const a = this.id(0, k); for (let i = 0; i < nx; i++) q[a + i] = Q[a + i] / R[a + i]; }
      this._haloS(q);
    }
  }

  /** 셀 중심의 상대 접선풍 */
  _v(c, i) { return this.m[c] / this.xc[i + H] - 0.5 * (this.cfg.f || 0) * this.xc[i + H]; }

  /** 느린 경향: 건조 솔버의 경향에 물의 무게, 전향력, 습윤 비열비 보정, 난류 경향을 더한다 */
  _slow() {
    super._slow();
    const { nx, nz, NX, R, FU, FW, FT, cfg } = this, g = cfg.g;
    if (this.nq) {
      this._sumQ(this.Qt);
      const D = this.Qt, B = this.Qtb;
      for (let k = 1; k < nz; k++) { const a = this.id(0, k); for (let i = 0; i < nx; i++) { const c = a + i; FW[c] -= g * 0.5 * (D[c] - B[c] + D[c - NX] - B[c - NX]); } }
      if (cfg.gammaFix) this._gamma();
    }
    if (cfg.swirl && cfg.f) { // v²/r + f v = m²/r³ − f²r/4. 원심력 항과 같은 꼴로 빼므로 정지 상태에서 정확히 상쇄된다
      const f2 = cfg.f * cfg.f / 4, xc = this.xc;
      for (let k = 0; k < nz; k++) { const a = this.id(0, k); for (let i = 1; i < nx; i++) { const c = a + i, j = i + H; FU[c] -= 0.5 * (R[c] * f2 * xc[j] + R[c - 1] * f2 * xc[j - 1]); } }
    }
    if (cfg.turb || cfg.surface) {
      const { tU, tW, tT } = this;
      for (let c = 0; c < this.N; c++) { FU[c] += tU[c]; FW[c] += tW[c]; FT[c] += tT[c]; }
    }
    if (cfg.swirl) this.FM.set(this.tM);
  }

  /** 습윤 비열비: Dθ_m/Dt = θ_m (1 − γ_m/γ) ∇·u, γ_m = c_pm/c_vm (명세 12) */
  _gamma() {
    const { nx, nz, NX, u, w, T, FT, vol, az, Au, dz, cfg } = this, { cp, cv } = CONST, { cpv, cvv, cpl } = MC, g0 = cp / cv;
    const iv = this.iv, Qv = this.Q[iv], R = this.R;
    for (let k = 0; k < nz; k++) { const a = this.id(0, k), h = dz[k + H];
      for (let i = 0; i < nx; i++) { const c = a + i, j = i + H;
        const div = (Au[j + 1] * h * u[c + 1] - Au[j] * h * u[c] + az[j] * (w[c + NX] - w[c])) / vol[c];
        const qv = Qv[c] / R[c], ql = (this.Qt[c] - Qv[c]) / R[c];
        const gm = (cp + cpv * qv + cpl * ql) / (cv + cvv * qv + cpl * ql);
        FT[c] += T[c] * (1 - gm / g0) * div;
      } }
  }

  /** RK 한 단계: 건조 솔버의 단계 뒤에 소단계 평균 질량 플럭스로 물을 나른다 */
  _stage(DT, n) {
    if (!this.nq) return super._stage(DT, n);
    this._qprim(); this.Ufo.set(this.Uf); this.Omo.set(this.Om);
    super._stage(DT, n);
    const { nx, nz, NX, Ufo, Omo, Uavg, Oavg, fx, fz } = this, last = DT === this.cfg.dt;
    for (let s = 0; s < this.nq; s++) {
      const q = this.qx[s], Q = this.Q[s], Q0 = this.Q0[s], tq = this.tQ[s];
      for (let k = 0; k <= nz; k++) { const a = this.id(0, k);
        for (let i = 0; i <= nx; i++) { const c = a + i;
          if (k < nz) { const F = Ufo[c] + Uavg[c] / n; fx[c] = F * f5(q, c - 1, 1, F); }
          if (i < nx) { const F = Omo[c] + Oavg[c] / n; fz[c] = F * fWall(q, c - NX, NX, F, this._wd(k)); }
        } }
      if (last) this._limit(Q0, tq, DT); // 양수 보존: 나가는 플럭스의 합이 스텝 시작의 물보다 크면 줄인다
      for (let k = 0; k < nz; k++) { const a = this.id(0, k);
        for (let i = 0; i < nx; i++) { const c = a + i; Q[c] = Q0[c] + DT * (tq[c] - (fx[c + 1] - fx[c] + fz[c + NX] - fz[c])); } }
    }
  }

  _limit(Q0, tq, DT) {
    const { nx, nz, NX, fx, fz, xq } = this;
    for (let k = 0; k < nz; k++) { const a = this.id(0, k);
      for (let i = 0; i < nx; i++) { const c = a + i;
        const out = DT * (Math.max(fx[c + 1], 0) + Math.max(-fx[c], 0) + Math.max(fz[c + NX], 0) + Math.max(-fz[c], 0));
        const have = Q0[c] + DT * Math.min(tq[c], 0);
        xq[c] = out > have ? Math.max(have, 0) / out : 1;
      }
      if (this.per) { xq[a - 1] = xq[a + nx - 1]; xq[a + nx] = xq[a]; } }
    for (let k = 0; k < nz; k++) { const a = this.id(0, k);
      for (let i = 0; i <= nx; i++) { const c = a + i; if (this.per || (i > 0 && i < nx)) fx[c] *= fx[c] > 0 ? xq[c - 1] : xq[c]; } }
    for (let k = 1; k < nz; k++) { const a = this.id(0, k);
      for (let i = 0; i < nx; i++) { const c = a + i; fz[c] *= fz[c] > 0 ? xq[c - NX] : xq[c]; } }
  }

  step() {
    const dt = this.cfg.dt;
    for (let s = 0; s < this.nq; s++) this.Q0[s].set(this.Q[s]);
    if (this.cfg.turb || this.cfg.surface) this._turb();
    super.step();
    if (this.nq || this.cfg.rterm || this.cfg.damp) this._physics(dt);
  }

  // ---------- 난류와 해면 플럭스 (스텝마다 한 번) ----------

  _turb() {
    const { nx, nz, NX, R, u, w, vol, Xu, Gw, dx, dz, xf, xc, az, cfg, Kh, Kv, S13, S12, Vz, N2, thd } = this;
    const edge = i => !this.per && (i === 0 || i === nx); // 옆 벽의 면 (주기 경계에는 없음)
    const cyl = this.cyl, swirl = cfg.swirl, tb = cfg.turb || { kind: 'none' }, g = cfg.g;
    const rf = i => cyl ? xf[i] : 1, rc = j => cyl ? xc[j] : 1;
    const smagW = tb.kind === 'smag' && tb.form === 'cm1'; if (smagW && (cyl || swirl)) throw new Error('smag의 cm1 꼴은 x–z 단면만 지원한다');
    const all = { dh: true, kv: true, kh: true, zz: true, rr: true }, cm = smagW ? { kv: true, kh: true } : tb.kind !== 'aniso' ? {} : tb.form === 'cm1' ? all : typeof tb.form === 'object' ? tb.form : {}; // CM1 꼴로 할 항목
    const { tU, tW, tM, tTh, tT, tQ, Kvf, Dhc } = this;
    tU.fill(0); tW.fill(0); tM.fill(0); tTh.fill(0); tT.fill(0); for (const t of tQ) t.fill(0);
    this._qprim(); if (this.nq) this._sumQ(this.Qt);
    const qv = this.iv >= 0 ? this.qx[this.iv] : null, qc = this.ic >= 0 ? this.qx[this.ic] : null;
    // 건조 온위(전체 값)
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.id(i, k); thd[c] = this.T[c] / R[c] / (1 + (qv ? MC.er * qv[c] : 0)); }
    this._haloS(thd);
    const V = (c, i) => swirl ? this._v(c, i) : 0;
    // 모서리의 τ13 변형 (u면·w면 교점), u면의 r∂(v/r)/∂r, w면의 ∂v/∂z
    for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) {
      const c = this.id(i, k), j = i + H;
      S13[c] = edge(i) || k === 0 || k === nz ? 0 : (u[c] - u[c - NX]) / Gw[c] + (w[c] - w[c - 1]) / Xu[j];
      if (swirl && k < nz) S12[c] = i === 0 || i === nx ? 0 : xf[i] * (V(c, i) / xc[j] - V(c - 1, i - 1) / xc[j - 1]) / Xu[j];
      if (swirl && i < nx) Vz[c] = k === 0 || k === nz ? 0 : (V(c, i) - V(c - NX, i)) / Gw[c];
    }
    // 부력 진동수 N_m²
    if ((tb.kind === 'smag' && !smagW) || tb.kind === 'aniso') this._n2(qv, qc);
    // 확산 계수 (셀 중심)
    let kmax = 0;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), j = i + H, h = dz[k + H];
      const ux = (u[c + 1] - u[c]) / dx[j], wz = (w[c + NX] - w[c]) / h, hoop = cyl ? 0.5 * (u[c] + u[c + 1]) / xc[j] : 0;
      const s13 = 0.25 * (S13[c] ** 2 + S13[c + 1] ** 2 + S13[c + NX] ** 2 + S13[c + NX + 1] ** 2);
      const s12 = swirl ? 0.5 * (S12[c] ** 2 + S12[c + 1] ** 2) : 0, vz = swirl ? 0.5 * (Vz[c] ** 2 + Vz[c + NX] ** 2) : 0;
      // CM1 꼴: 2(r∂(u/r)/∂r)² + 2(∂w/∂z)² + (r∂(v/r)/∂r)² (x–z에서는 2(∂u/∂x)² + 2(∂w/∂z)² + …)
      const Dh = cm.dh ? 2 * this._srr(i, k) ** 2 + 2 * wz * wz + s12 : 2 * ux * ux + 2 * hoop * hoop + s12, Dv = s13 + vz; Dhc[c] = Dh;
      let kh = 0, kv = 0;
      if (smagW) continue; // w면에서 구한다 (_ksmag)
      if (tb.kind === 'smag') { const L = 0.18 * Math.cbrt(dx[j] * dx[j] * h); kh = kv = L * L * Math.sqrt(Math.max(Dh + Dv + 2 * wz * wz - N2[c] / tb.Pr, 0)); }
      else if (tb.kind === 'aniso') {
        const z = this.zc[c] - this.zf[0], l = 1 / Math.sqrt(1 / (tb.linf * tb.linf) + 1 / (MC.kap * z) ** 2);
        kh = tb.lh * tb.lh * Math.sqrt(Dh); kv = l * l * Math.sqrt(Math.max(Dv - N2[c], 0));
      } else if (tb.kind === 'const') kh = kv = tb.K;
      Kh[c] = kh; Kv[c] = kv;
      kmax = Math.max(kmax, kh * 4 / (dx[j] * dx[j]) + kv * 4 / (h * h));
    }
    if (smagW) kmax = this._ksmag(qv); else if (cm.kv || cm.kh) kmax = this._kface(cm, qv);
    this.Kmax = kmax * cfg.dt; // 운동량 법선 응력(2K)까지 넣은 확산 수 Σ 2K Δt/Δ²의 2배
    this._haloS(Kh); this._haloS(Kv);
    const rho = c => R[c] / vol[c], Pr = tb.Pr || 1, rhoA = this.xq;
    for (let c = 0; c < this.N; c++) rhoA[c] = R[c] / vol[c];
    this._haloS(rhoA);
    const avg4 = (A, c) => 0.25 * (A[c] + A[c - 1] + A[c - NX] + A[c - NX - 1]);
    // K_v: 모서리와 w면의 값. CM1 꼴은 w면에서 구한 값을 바로 쓰고, 기본 꼴은 셀 중심 값을 평균한다
    const kvCorner = cm.kv ? c => 0.5 * (Kvf[c] + Kvf[c - 1]) : c => avg4(Kv, c), kvFace = cm.kv ? c => Kvf[c] : c => 0.5 * (Kv[c] + Kv[c - NX]);
    const rr2 = cm.rr && cyl;
    // 해면 플럭스
    if (cfg.surface) this._surface(qv);
    const { tx, tt, H: Hs, E: Es } = this.sfc;
    // u: τrr (셀 중심), τrz (모서리), τθθ (u면)
    for (let k = 0; k < nz; k++) for (let i = this.i0; i < nx; i++) {
      const c = this.id(i, k), j = i + H, h = dz[k + H];
      const trr = cc => 2 * rho(cc) * Kh[cc] * (u[cc + 1] - u[cc]) / dx[(cc % NX)];
      const trz = (cc, kk) => kk === 0 ? (cfg.surface ? 0.5 * (tx[i - 1] + tx[i]) : 0) : kk === nz ? 0 : avg4(rhoA, cc) * kvCorner(cc) * S13[cc];
      const vert = rf(i) * Xu[j] * (trz(c + NX, k + 1) - trz(c, k));
      if (rr2) { // CM1 꼴: τ = 2ρK_h r∂(u/r)/∂r, F_u = (1/r²)∂(r²τ)/∂r (K가 일정하면 기본 꼴과 같다)
        const t = (ii, cc) => 2 * rho(cc) * Kh[cc] * this._srr(ii, k);
        tU[c] = h * (xc[j] * xc[j] * t(i, c) - xc[j - 1] * xc[j - 1] * t(i - 1, c - 1)) / xf[i] + vert; continue;
      }
      let F = rc(j) * h * trr(c) - rc(j - 1) * h * trr(c - 1) + vert;
      if (cyl) { const rho_f = 0.5 * (rho(c) + rho(c - 1)), K = 0.5 * (Kh[c] + Kh[c - 1]); F -= Xu[j] * h * 2 * rho_f * K * u[c] / xf[i]; }
      tU[c] = F;
    }
    // w: τrz (모서리), τzz (셀 중심)
    for (let k = 1; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), j = i + H;
      const trz = (cc, ii) => edge(ii) ? 0 : avg4(rhoA, cc) * kvCorner(cc) * S13[cc];
      const tzz = cc => 2 * rho(cc) * Kv[cc] * (w[cc + NX] - w[cc]) / dz[Math.floor(cc / NX)];
      tW[c] = rf(i + 1) * Gw[c] * trz(c + 1, i + 1) - rf(i) * Gw[c] * trz(c, i) + (cm.zz ? 0 : az[j] * (tzz(c) - tzz(c - NX)));
    }
    if (cm.zz) this._zzImplicit();
    // 각운동량: τrθ (u면), τθz (w면)
    if (swirl) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), j = i + H, h = dz[k + H];
      const trt = (cc, ii) => ii === 0 || ii === nx ? 0 : 0.5 * (rho(cc) + rho(cc - 1)) * 0.5 * (Kh[cc] + Kh[cc - 1]) * S12[cc];
      const ttz = (cc, kk) => kk === 0 ? (cfg.surface ? tt[i] : 0) : kk === nz ? 0 : 0.5 * (rho(cc) + rho(cc - NX)) * kvFace(cc) * Vz[cc];
      tM[c] = h * (xf[i + 1] * xf[i + 1] * trt(c + 1, i + 1) - xf[i] * xf[i] * trt(c, i)) + az[j] * xc[j] * (ttz(c + NX, k + 1) - ttz(c, k));
    }
    // 스칼라: θ(전체)와 물
    const scal = (phi, out, sflux) => {
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const c = this.id(i, k), j = i + H, h = dz[k + H];
        const fxr = (cc, ii) => edge(ii) ? 0 : rf(ii) * h * 0.5 * (rho(cc) + rho(cc - 1)) * 0.5 * (Kh[cc] + Kh[cc - 1]) / Pr * (phi[cc] - phi[cc - 1]) / Xu[ii + H];
        const fzr = (cc, kk) => kk === 0 ? (sflux ? -rho(cc) * sflux[i] : 0) : kk === nz ? 0 : 0.5 * (rho(cc) + rho(cc - NX)) * kvFace(cc) / Pr * (phi[cc] - phi[cc - NX]) / Gw[cc];
        out[c] = fxr(c + 1, i + 1) - fxr(c, i) + az[j] * (fzr(c + NX, k + 1) - fzr(c, k));
      }
    };
    scal(thd, tTh, cfg.surface ? Hs : null);
    for (let s = 0; s < this.nq; s++) scal(this.qx[s], tQ[s], cfg.surface && s === this.iv ? Es : null);
    // θ와 q_v의 경향을 θ_m 질량의 경향으로
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), v = qv ? qv[c] : 0;
      tT[c] = (1 + MC.er * v) * tTh[c] + (qv ? thd[c] * MC.er * tQ[this.iv][c] : 0);
    }
  }

  /** CM1 꼴의 반지름 방향 변형률 r∂(u/r)/∂r [1/s] (x–z에서는 ∂u/∂x). 대칭축의 면에서는 u/r → ∂u/∂r */
  _srr(i, k) {
    const { u, dx, xf, xc } = this, c = this.id(i, k), j = i + H;
    if (!this.cyl) return (u[c + 1] - u[c]) / dx[j];
    const b = u[c + 1] / xf[i + 1]; return xc[j] * (b - (i === 0 ? b : u[c] / xf[i])) / dx[j];
  }

  /** CM1 꼴의 τ_zz = 2ρK_h ∂w/∂z. K_h가 커서(층 두께 500 m에서 확산 수 1 이상) CM1처럼 후방 오일러로 푼다. w의 변화를 W의 경향으로 바꿔 더한다 */
  _zzImplicit() {
    const { nx, nz, NX, R, w, vol, az, dz, Kh, tW, cfg } = this, dt = cfg.dt, a = new Float64Array(nz + 1), b = new Float64Array(nz + 1), q = (c, k) => 2 * R[c] / vol[c] * Kh[c] / dz[k + H];
    for (let i = 0; i < nx; i++) { const A = az[i + H]; a[0] = b[0] = 0; // 위·아래 면에서 w = 0
      for (let k = 1; k < nz; k++) { const c = this.id(i, k), m = 0.5 * (R[c] + R[c - NX]) / (dt * A), lo = q(c - NX, k - 1), hi = q(c, k), d = m + lo + hi - lo * a[k - 1]; a[k] = hi / d; b[k] = (m * w[c] + lo * b[k - 1]) / d; }
      let up = 0; for (let k = nz - 1; k >= 1; k--) { const c = this.id(i, k); up = b[k] + a[k] * up; tW[c] += 0.5 * (R[c] + R[c - NX]) * (up - w[c]) / dt; } }
  }

  /** CM1 꼴의 확산 계수 (turb.F turbparam_vert·turbparam_horiz): K_v는 w면에서, K_h는 w면에서 구해 셀 중심으로 평균. 최대 확산 수 [1/s]를 돌려준다 */
  _kface(cm, qv) {
    const { nx, nz, NX, Kh, Kv, Kvf, Dhc, S13, Vz, dx, dz, Gw, cfg, thd, R } = this, tb = cfg.turb, g = cfg.g, { cp, Rd, p0 } = CONST, { cpv, cpl, eps } = MC, sw = cfg.swirl;
    const at = c => { // 셀의 기압, 기온, q_v, 전체 액체수, 구름물, 밀도 온위
      const p = this.p[c] + this.pb[c], q = qv ? qv[c] : 0, qt = this.nq ? this.Qt[c] / R[c] : 0, qc = this.ic >= 0 ? Math.max(this.qx[this.ic][c], 0) : 0;
      return { p, T: thd[c] * Math.pow(p / p0, Rd / cp), q, qt, qs: q + qc, thr: thd[c] * (1 + q / eps) / (1 + qt) };
    };
    let kmax = 0; const kf = new Float64Array(nz + 1);
    for (let i = 0; i < nx; i++) {
      let a = at(this.id(i, 0)); Kvf[this.id(i, 0)] = 0; Kvf[this.id(i, nz)] = 0;
      for (let k = 1; k < nz; k++) {
        const c = this.id(i, k), b = at(c), h = Gw[c];
        let n2 = g * Math.log(b.thr / a.thr) / h;
        if (qv) { const p = 0.5 * (a.p + b.p), T = 0.5 * (a.T + b.T), qs = qsat(p, T), tot = 0.5 * (a.qs + b.qs), ql = Math.max(tot - qs, 0);
          if (ql > NMSAT) { const L = latent(T), d = 17.67 * 243.5 * qs / ((T - 29.65) * (T - 29.65)), gam = g * (1 + 0.5 * (a.qt + b.qt)) * (1 + L * qs / (Rd * T)) / (cp + cpv * (tot - ql) + cpl * ql + L * d);
            n2 = g * ((Math.log(b.T / a.T) / h + gam / T) * (1 + T * d / (eps + qs)) - Math.log((1 + b.qt) / (1 + a.qt)) / h); } }
        const z = this.zf[k] - this.zf[0], l2 = 1 / (1 / (tb.linf * tb.linf) + 1 / (MC.kap * z) ** 2), D = 0.5 * (S13[c] ** 2 + S13[c + 1] ** 2) + (sw ? Vz[c] ** 2 : 0);
        Kvf[c] = l2 * Math.sqrt(Math.max(D - n2 / tb.Pr, 0));
        kf[k] = tb.lh * tb.lh * Math.sqrt(0.5 * (Dhc[c - NX] + Dhc[c]));
        a = b;
      }
      kf[0] = Math.max(0, 2 * kf[1] - kf[2]); kf[nz] = 0; // CM1: 맨 아래는 외삽, 맨 위는 0 (bcw)
      for (let k = 0; k < nz; k++) { const c = this.id(i, k), j = i + H, h = dz[k + H];
        if (cm.kh) Kh[c] = 0.5 * (kf[k] + kf[k + 1]);
        if (cm.kv) Kv[c] = 0.5 * (Kvf[c] + Kvf[c + NX]); // 진단과 화면용
        kmax = Math.max(kmax, Kh[c] * 4 / (dx[j] * dx[j]) + (cm.kv ? Math.max(Kvf[c], Kvf[c + NX]) : Kv[c]) * 4 / (h * h)); } // τ_zz는 음해법이라 넣지 않는다
    }
    return kmax;
  }

  /**
   * CM1 꼴의 Smagorinsky 확산 계수 (turb.F turbsmag·calcdef·calcnm, tconfig = 1): K를 w면에서 구한다.
   * D² = 2[(∂u/∂x)² + (∂w/∂z)²]의 위아래 셀 평균 + (∂u/∂z + ∂w/∂x)²의 좌우 모서리 평균, N_m²는 위아래 셀로 구한 포화·불포화 식 (_kface와 같다).
   * 맨 아래와 맨 위 면의 K는 0 (CM1 bcw). 셀 중심의 K는 위아래 면의 평균. 최대 확산 수 [1/s]를 돌려준다
   */
  _ksmag(qv) {
    const { nx, nz, NX, Kh, Kv, Kvf, S13, u, w, dx, dz, Gw, cfg, thd, R } = this, tb = cfg.turb, g = cfg.g, { cp, Rd, p0 } = CONST, { cpv, cpl, eps } = MC;
    const at = c => {
      const p = this.p[c] + this.pb[c], q = qv ? qv[c] : 0, qt = this.nq ? this.Qt[c] / R[c] : 0, qc = this.ic >= 0 ? Math.max(this.qx[this.ic][c], 0) : 0;
      return { p, T: thd[c] * Math.pow(p / p0, Rd / cp), q, qt, qs: q + qc, thr: thd[c] * (1 + q / eps) / (1 + qt) };
    };
    const s2 = c => { const j = (c % NX), k = Math.floor(c / NX), ux = (u[c + 1] - u[c]) / dx[j], wz = (w[c + NX] - w[c]) / dz[k]; return ux * ux + wz * wz; }; // 셀의 (∂u/∂x)² + (∂w/∂z)²
    let kmax = 0;
    for (let i = 0; i < nx; i++) {
      let a = at(this.id(i, 0)); Kvf[this.id(i, 0)] = 0; Kvf[this.id(i, nz)] = 0;
      for (let k = 1; k < nz; k++) {
        const c = this.id(i, k), b = at(c), h = Gw[c];
        let n2 = g * Math.log(b.thr / a.thr) / h;
        if (qv) { const p = 0.5 * (a.p + b.p), T = 0.5 * (a.T + b.T), qs = qsat(p, T), tot = 0.5 * (a.qs + b.qs), ql = Math.max(tot - qs, 0);
          if (ql > NMSAT) { const L = latent(T), d = 17.67 * 243.5 * qs / ((T - 29.65) * (T - 29.65)), gam = g * (1 + 0.5 * (a.qt + b.qt)) * (1 + L * qs / (Rd * T)) / (cp + cpv * (tot - ql) + cpl * ql + L * d);
            n2 = g * ((Math.log(b.T / a.T) / h + gam / T) * (1 + T * d / (eps + qs)) - Math.log((1 + b.qt) / (1 + a.qt)) / h); } }
        const D = (s2(c - NX) + s2(c)) + 0.5 * (S13[c] ** 2 + S13[c + 1] ** 2), L = 0.18 * Math.cbrt(dx[i + H] * dx[i + H] * h);
        Kvf[c] = L * L * Math.sqrt(Math.max(D - n2 / tb.Pr, 0));
        a = b;
      }
      for (let k = 0; k < nz; k++) { const c = this.id(i, k), j = i + H, hh = dz[k + H]; Kh[c] = Kv[c] = 0.5 * (Kvf[c] + Kvf[c + NX]);
        kmax = Math.max(kmax, Kh[c] * 4 / (dx[j] * dx[j]) + Math.max(Kvf[c], Kvf[c + NX]) * 4 / (hh * hh)); }
    }
    if (this.per) for (let k = 1; k < nz; k++) { const a = this.id(0, k), b = this.id(nx - 1, k); Kvf[a - 1] = Kvf[b]; Kvf[b + 1] = Kvf[a]; } // 모서리 평균에 쓰는 옆 칸
    return kmax;
  }

  /** 셀 중심의 N_m² (명세 12): 구름이 없으면 g ∂ln θ_ρ/∂z, 구름이 있으면 Durran & Klemp (1982)의 포화 식 */
  _n2(qv, qc) {
    const { nx, nz, R, N2, thd, cfg } = this, g = cfg.g, { cp, Rd } = CONST, eps = MC.eps;
    const qt = (c) => this.nq ? this.Qt[c] / R[c] : 0;
    if (this.nq) this._sumQ(this.Qt);
    const st = c => { const p = this.p[c] + this.pb[c], T = thd[c] * Math.pow(p / CONST.p0, Rd / cp); return { p, T }; };
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const c = this.id(i, k), lo = k === 0 ? c : this.id(i, k - 1), hi = k === nz - 1 ? c : this.id(i, k + 1), dzz = this.zc[hi] - this.zc[lo];
      if (qc && qc[c] > NMSAT) { // 구름물이 문턱(CM1 turb.F calcnm의 nmsat)을 넘을 때만 포화 식
        const s0 = st(lo), s1 = st(hi), sc = st(c), L = latent(sc.T), qs = qsat(sc.p, sc.T);
        const A = (1 + L * qs / (Rd * sc.T)) / (1 + eps * L * L * qs / (cp * Rd * sc.T * sc.T));
        N2[c] = g * (A * ((Math.log(thd[hi]) - Math.log(thd[lo])) / dzz + L / (cp * sc.T) * (qsat(s1.p, s1.T) - qsat(s0.p, s0.T)) / dzz) - (qt(hi) - qt(lo)) / dzz);
      } else {
        const tr = cc => thd[cc] * (1 + (qv ? qv[cc] / eps : 0)) / (1 + qt(cc));
        N2[c] = g * (Math.log(tr(hi)) - Math.log(tr(lo))) / dzz;
      }
    }
  }

  _surface(qv) {
    const { nx, R, u, vol, cfg, sfc } = this, g = cfg.g;
    for (let i = 0; i < nx; i++) {
      const c = this.id(i, 0), u1 = 0.5 * (u[c] + u[c + 1]), v1 = cfg.swirl ? this._v(c, i) : 0, s1 = Math.hypot(u1, v1);
      const rho = R[c] / vol[c], za = this.zc[c] - this.zf[0], q1 = qv ? qv[c] : 0, qt = this.nq ? this.Qt[c] / R[c] : 0;
      const ps = this.p[c] + this.pb[c] + rho * (1 + qt) * g * za;
      const f = surfaceFlux(cfg.surface, za, s1, this.thd[c], q1, ps);
      sfc.tx[i] = s1 > 0 ? rho * f.ust * f.ust * u1 / s1 : 0; sfc.tt[i] = s1 > 0 ? rho * f.ust * f.ust * v1 / s1 : 0;
      sfc.H[i] = f.H; sfc.E[i] = qv ? f.E : 0; sfc.rho[i] = rho;
    }
  }

  // ---------- 스텝 뒤의 물리 과정 ----------

  _physics(dt) {
    const { nx, nz, R, T, vol, cfg } = this, { Rd, cv, cp, p0 } = CONST, { Rv, er } = MC;
    if (cfg.surface && this.iv >= 0) for (let i = 0; i < nx; i++) this.evap += dt * this.az[i + H] * this.sfc.rho[i] * this.sfc.E[i];
    if (this.nq) { for (const Q of this.Q) this._pdef(Q); this._fall(dt); }
    const Qv = this.Q[this.iv], Qc = this.Q[this.ic], Qr = this.ir >= 0 ? this.Q[this.ir] : null;
    const rt = cfg.rterm, dm = cfg.damp;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), V = vol[c], Rc = R[c], rho = Rc / V;
      let qv = Qv ? Qv[c] / Rc : 0;
      if (this.nq) {
        let qc = Qc[c] / Rc, qr = Qr ? Qr[c] / Rc : 0;
        let p = this._pres(T[c], V), th = T[c] / Rc / (1 + er * qv), Ta = th * Math.pow(p / p0, Rd / cp);
        let changed = false;
        if (cfg.micro === 'kessler') { const o = kessler(dt, rho, p, Ta, qv, qc, qr); if (o.qv !== qv || o.qc !== qc) changed = true; ({ T: Ta, qv, qc, qr } = o); }
        if (cfg.adjust) { const o = satadj(rho, Ta, qv, qc, qc + qr); if (o) { ({ T: Ta, qv, qc } = o); changed = true; } }
        if (changed) {
          p = rho * (Rd + Rv * qv) * Ta;
          T[c] = V * p0 / Rd * Math.pow(p / p0, cv / cp);
          Qv[c] = Rc * qv; Qc[c] = Rc * qc; if (Qr) Qr[c] = Rc * qr;
        }
      }
      if (rt || dm) {
        let th = T[c] / Rc / (1 + er * qv);
        if (rt) { const d = th - this.thdb[c]; th += dt * Math.max(-rt.cap, Math.min(rt.cap, -d)) / rt.tau; }
        if (dm) { const a = dt * this._alpha(this.xc[i + H], this.zc[c]); th = (th + a * this.thdb[c]) / (1 + a); }
        T[c] = Rc * th * (1 + er * qv);
      }
    }
    if (dm) this._damp(dt);
    this._prim();
  }

  /** 흡수층 계수 α(x, z) [1/s]. 옆 흡수층은 연직속도에만 작용한다(side = true, CM1 r22.0 param.F의 hrdamp와 같음).
   *  θ까지 기본장으로 되돌리면 상승하는 기둥의 단열 냉각이 지워져 약한 상승이 멈추지 않고 가짜 대류로 자란다 */
  _alpha(x, z, side = false) {
    const d = this.cfg.damp, top = this.zf[this.nz], L = this.xf[this.nx];
    let t = 0;
    if (d.zd != null && z > d.zd) t = 0.5 * (1 - Math.cos(Math.PI * (z - d.zd) / (top - d.zd)));
    if (side && d.xd != null && x > L - d.xd) t = Math.max(t, 0.5 * (1 - Math.cos(Math.PI * (x - (L - d.xd)) / d.xd)));
    return d.alpha * t;
  }

  _damp(dt) {
    const { nx, nz, R, U, W, M, cfg } = this, f = cfg.f || 0;
    if (this.per) for (let k = 0; k < nz; k++) { const a = this.id(0, k); R[a - 1] = R[a + nx - 1]; }
    for (let k = 0; k < nz; k++) for (let i = this.i0; i < nx; i++) {
      const c = this.id(i, k), a = dt * this._alpha(this.xf[i], this.zc[c]); if (!a) continue;
      const tgt = cfg.u0 ? 0.5 * (R[c] + R[c - 1]) * cfg.u0(this.zc[c]) : 0; U[c] = (U[c] + a * tgt) / (1 + a);
    }
    for (let k = 1; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), a = dt * this._alpha(this.xc[i + H], this.zf[k], true); if (a) W[c] /= 1 + a;
    }
    if (cfg.swirl) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), r = this.xc[i + H], a = dt * this._alpha(r, this.zc[c]); if (a) M[c] = (M[c] + a * R[c] * 0.5 * f * r * r) / (1 + a);
    }
  }

  /** 음수 보정 (CM1 pdefq): 기둥마다 음수를 0으로 바꾸고 같은 기둥의 양수를 줄인다. 기둥 전체가 모자라면 영역 전체에서 줄인다 */
  _pdef(Q) {
    const { nx, nz } = this; let deficit = 0;
    for (let i = 0; i < nx; i++) {
      let neg = 0, pos = 0;
      for (let k = 0; k < nz; k++) { const v = Q[this.id(i, k)]; if (v < 0) neg += v; else pos += v; }
      if (neg === 0) continue;
      this.fixed -= neg;
      if (pos + neg >= 0) { const s = (pos + neg) / pos; for (let k = 0; k < nz; k++) { const c = this.id(i, k); Q[c] = Q[c] < 0 ? 0 : Q[c] * s; } }
      else { deficit += pos + neg; for (let k = 0; k < nz; k++) Q[this.id(i, k)] = 0; }
    }
    if (deficit < 0) {
      let pos = 0; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) pos += Q[this.id(i, k)];
      const s = Math.max(pos + deficit, 0) / pos; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) Q[this.id(i, k)] *= s;
    }
  }

  /** 낙하 (CM1 fallout: 1차 풍상, 기둥마다 쿠랑 수 1 이하의 소단계). 지면에 닿은 물은 rain에 쌓는다 */
  _fall(dt) {
    const { nx, nz, R, vol, dz, az, cfg } = this, mi = cfg.micro;
    if (!mi) return;
    const Q = mi === 'kessler' ? this.Q[this.ir] : this.Q[this.ic];
    const v = new Float64Array(nz), rq = new Float64Array(nz + 1);
    for (let i = 0; i < nx; i++) {
      let cr = 0;
      for (let k = 0; k < nz; k++) {
        const c = this.id(i, k), rho = R[c] / vol[c], q = Q[c] / R[c];
        v[k] = mi === 'kessler' ? vRain(rho, q) : q > 1e-3 ? cfg.vt : 0;
        cr = Math.max(cr, v[k] * dt / dz[k + H]);
      }
      if (cr === 0) continue;
      const nf = Math.max(1, Math.floor(cr + 1)), d = dt / nf, A = az[i + H];
      for (let n = 0; n < nf; n++) {
        for (let k = 0; k < nz; k++) { const c = this.id(i, k); rq[k] = A * (R[c] / vol[c]) * v[k] * Math.max(0, Q[c] / R[c]); }
        rq[nz] = 0;
        for (let k = 0; k < nz; k++) Q[this.id(i, k)] += d * (rq[k + 1] - rq[k]);
        this.rain[i] += d * rq[0]; this.rainTotal += d * rq[0];
      }
    }
  }

  // ---------- 초기화 ----------

  /** 위치마다 { th: 건조 온위 [K], qv, qc, qr } (없는 값은 기본장)를 주고 기압은 기본장과 같게 둔다 */
  setMoist(fn) {
    for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
      const c = this.id(i, k), o = fn(this.xc[i + H], this.zc[c]) || {};
      const qv = o.qv ?? this.qvb[c], th = o.th ?? this.thdb[c];
      const T = this.Rb[c] * this.thb[c], R = T / (th * (1 + MC.er * qv));
      const r0 = this.R[c]; this.T[c] = T; this.R[c] = R;
      if (this.cfg.swirl) this.M[c] *= R / r0;
      if (!this.per && this.U[c] && this.cfg.u0) this.U[c] *= R / r0;
      if (this.nq) {
        this.Q[this.iv][c] = R * qv;
        if (this.ic >= 0) this.Q[this.ic][c] = R * (o.qc ?? o.ql ?? this.qlb[c]);
        if (this.ir >= 0) this.Q[this.ir][c] = R * (o.qr ?? 0);
      }
    }
    if (this.per && this.cfg.u0) { this._haloS(this.R); for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) { const c = this.id(i, k); this.U[c] = 0.5 * (this.R[c] + this.R[c - 1]) * this.cfg.u0(this.zc[c]); } }
    this._prim(); this.W0tot = this.water();
  }

  /**
   * 축대칭 소용돌이 v(r, z)와 균형을 맞춘다 (명세 12): 수평은 이 코드의 이산 경도풍 식을 바깥에서 안으로 정확히,
   * 연직은 중앙 차분 정역학으로. 상대습도는 기본장 값을 유지한다.
   */
  balance(vfn) {
    const { nx, nz, NX, vol, xf, xc, dz, pb, Rb, cfg } = this, f = cfg.f || 0, g = cfg.g, { p0, Rd, cv, cp } = CONST, { Rv } = MC;
    const N = this.N, R = Float64Array.from(Rb), p = new Float64Array(N), C = new Float64Array(N), qv = Float64Array.from(this.qvb), rh = new Float64Array(N);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), r = xc[i + H], v = vfn(r, this.zc[c]); C[c] = v * v / r + f * v;
      const Ta = this.thdb[c] * Math.pow(pb[c] / p0, Rd / cp); rh[c] = this.qvb[c] / qsat(pb[c], Ta);
    }
    for (let it = 0; it < 60; it++) {
      let dmax = 0;
      for (let k = 0; k < nz; k++) { const a = this.id(0, k), h = dz[k + H]; p[a + nx - 1] = 0;
        for (let i = nx - 1; i >= 1; i--) { const c = a + i; p[c - 1] = p[c] - 0.5 * (R[c] * C[c] + R[c - 1] * C[c - 1]) / (xf[i] * h); } }
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const c = this.id(i, k), lo = k === 0 ? c : c - NX, hi = k === nz - 1 ? c : c + NX;
        const D = -vol[c] / g * (p[hi] - p[lo]) / (this.zc[hi] - this.zc[lo]);
        const Mt = Rb[c] * (1 + this.qvb[c] + this.qlb[c]) + D, P = pb[c] + p[c];
        let q = qv[c], Rn = R[c];
        for (let n = 0; n < 30; n++) { Rn = Mt / (1 + q); const Ta = P / (Rn / vol[c] * (Rd + Rv * q)); const qn = rh[c] * qsat(P, Ta); if (Math.abs(qn - q) < 1e-15) { q = qn; break; } q = qn; }
        dmax = Math.max(dmax, Math.abs(Rn / R[c] - 1)); R[c] = Rn; qv[c] = q;
      }
      if (dmax < 1e-13) break;
    }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = this.id(i, k), r = xc[i + H];
      this.R[c] = R[c]; this.T[c] = vol[c] * p0 / Rd * Math.pow((pb[c] + p[c]) / p0, cv / cp);
      if (this.nq) { this.Q[this.iv][c] = R[c] * qv[c]; for (let s = 0; s < this.nq; s++) if (s !== this.iv) this.Q[s][c] = 0; }
      this.M[c] = R[c] * (r * vfn(r, this.zc[c]) + 0.5 * f * r * r);
    }
    this._prim(); this.W0tot = this.water();
  }

  // ---------- 진단 ----------

  /** 영역의 물 총량 (축대칭은 2π를 뺀 값) [kg] */
  water() { let s = 0; for (const Q of this.Q) for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) s += Q[this.id(i, k)]; return s; }

  totals() { const t = super.totals(); t.water = this.water(); t.rain = this.rainTotal; t.evap = this.evap; return t; }

  health() {
    const h = super.health();
    return { ...h, diff: this.Kmax, ok: h.ok && this.Kmax < 1 && Number.isFinite(this.Kmax) };
  }

  field(name) {
    const { nx, nz, R } = this, o = new Float32Array(nx * nz), g = this.cfg.g;
    const q = s => c => s >= 0 ? this.Q[s][c] / R[c] : 0;
    const qt = c => { let s = 0; for (const Q of this.Q) s += Q[c]; return s / R[c]; };
    const thd = c => this.T[c] / R[c] / (1 + MC.er * q(this.iv)(c));
    const get = {
      v: (c, i) => this._v(c, i), qv: q(this.iv), qc: q(this.ic), ql: q(this.ic), qr: q(this.ir),
      th: c => thd(c) - this.thdb[c],
      thr: c => thd(c) * (1 + q(this.iv)(c) / MC.eps) / (1 + qt(c)) - this.thdb[c] * (1 + this.qvb[c] / MC.eps) / (1 + this.qvb[c] + this.qlb[c]),
      buoy: c => { let s = 0, b = 0; for (const Q of this.Q) s += Q[c]; b = this.Rb[c] * (1 + this.qvb[c] + this.qlb[c]); return -g * (R[c] + s - b) / R[c]; },
      Ta: c => thd(c) * Math.pow((this.p[c] + this.pb[c]) / CONST.p0, CONST.Rd / CONST.cp),
      rh: c => { const p = this.p[c] + this.pb[c], T = thd(c) * Math.pow(p / CONST.p0, CONST.Rd / CONST.cp); return q(this.iv)(c) / qsat(p, T); },
      Kv: c => this.Kv[c], Kh: c => this.Kh[c],
    };
    if (!get[name]) return super.field(name);
    const f = get[name];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) o[k * nx + i] = f(this.id(i, k), i, k);
    return o;
  }
}
