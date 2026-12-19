// CM1 r22.0 turb.F와 같은 위치의 난류 계산 (w면의 N_m²와 Smagorinsky K). moist.js의 MoistSolver가 부른다 (명세 12)
import { CONST } from './solver.js';
import { MC, qsat, latent, NMSAT } from './moist.js';

/** 셀의 기압, 기온, q_v, 전체 물, q_v + 구름물, 밀도 온위 (면의 N_m²용) */
export function cell(s, c, qv) {
  const { R, thd } = s, { cp, Rd, p0 } = CONST, p = s.p[c] + s.pb[c], q = qv ? qv[c] : 0, qt = s.nq ? s.Qt[c] / R[c] : 0, qc = s.ic >= 0 ? Math.max(s.qx[s.ic][c], 0) : 0;
  return { p, T: thd[c] * Math.pow(p / p0, Rd / cp), q, qt, qs: q + qc, thr: thd[c] * (1 + q / MC.eps) / (1 + qt) };
}

/** 두 셀 a(아래), b(위) 사이 면의 N_m² (CM1 turb.F calcnm): 면 평균 q_v + q_c가 면의 q_s보다 문턱 이상 많으면 포화 식. h: 면 간격 */
export function n2face(s, a, b, h, qv) {
  const g = s.cfg.g, { cp, Rd } = CONST, { cpv, cpl, eps } = MC; let n2 = g * Math.log(b.thr / a.thr) / h;
  if (qv) { const p = 0.5 * (a.p + b.p), T = 0.5 * (a.T + b.T), qs = qsat(p, T), tot = 0.5 * (a.qs + b.qs), ql = Math.max(tot - qs, 0);
    if (ql > NMSAT) { const L = latent(T), d = 17.67 * 243.5 * qs / ((T - 29.65) * (T - 29.65)), gam = g * (1 + 0.5 * (a.qt + b.qt)) * (1 + L * qs / (Rd * T)) / (cp + cpv * (tot - ql) + cpl * ql + L * d);
      n2 = g * ((Math.log(b.T / a.T) / h + gam / T) * (1 + T * d / (eps + qs)) - Math.log((1 + b.qt) / (1 + a.qt)) / h); } }
  return n2;
}

/**
 * CM1 꼴의 Smagorinsky 확산 계수 (turb.F turbsmag·calcdef·calcnm, tconfig = 1): K를 w면에서 구한다.
 * D² = 2[(∂u/∂x)² + (∂w/∂z)²]의 위아래 셀 평균 + (∂u/∂z + ∂w/∂x)²의 좌우 모서리 평균, N_m²는 n2face (moist.js _kface와 같다).
 * 맨 아래와 맨 위 면의 K는 0 (CM1 bcw). 셀 중심의 K는 위아래 면의 평균. 최대 확산 수 [1/s]를 돌려준다
 */
export function ksmag(s, qv) {
  const { nx, nz, NX, Kh, Kv, Kvf, S13, u, w, dx, dz, Gw, cfg } = s, tb = cfg.turb, H = 3;
  const s2 = c => { const j = (c % NX), k = Math.floor(c / NX), ux = (u[c + 1] - u[c]) / dx[j], wz = (w[c + NX] - w[c]) / dz[k]; return ux * ux + wz * wz; }; // 셀의 (∂u/∂x)² + (∂w/∂z)²
  let kmax = 0;
  for (let i = 0; i < nx; i++) {
    let a = cell(s, s.id(i, 0), qv); Kvf[s.id(i, 0)] = 0; Kvf[s.id(i, nz)] = 0;
    for (let k = 1; k < nz; k++) {
      const c = s.id(i, k), b = cell(s, c, qv), h = Gw[c], n2 = n2face(s, a, b, h, qv);
      const D = (s2(c - NX) + s2(c)) + 0.5 * (S13[c] ** 2 + S13[c + 1] ** 2), L = 0.18 * Math.cbrt(dx[i + H] * dx[i + H] * h);
      Kvf[c] = L * L * Math.sqrt(Math.max(D - n2 / tb.Pr, 0));
      a = b;
    }
    for (let k = 0; k < nz; k++) { const c = s.id(i, k), j = i + H, hh = dz[k + H]; Kh[c] = Kv[c] = 0.5 * (Kvf[c] + Kvf[c + NX]);
      kmax = Math.max(kmax, Kh[c] * 4 / (dx[j] * dx[j]) + Math.max(Kvf[c], Kvf[c + NX]) * 4 / (hh * hh)); }
  }
  if (s.per) for (let k = 1; k < nz; k++) { const a = s.id(0, k), b = s.id(nx - 1, k); Kvf[a - 1] = Kvf[b]; Kvf[b + 1] = Kvf[a]; } // 모서리 평균에 쓰는 옆 칸
  return kmax;
}
