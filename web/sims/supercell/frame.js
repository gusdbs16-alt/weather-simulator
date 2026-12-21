// 슈퍼셀 화면의 단면과 3차원 장. 계산 작업자(worker.js)와 첫 화면 그림(scripts/snap_supercell.mjs)이 같이 쓴다.
// 입력은 gpu.js의 원시 변수 [θ_m′, p′, u, v, w, q_v, q_c, q_r] (장마다 길이 NF = NH(nz + 1))와 누적 강수 [kg/m²].
// 진단(시계열)은 physics.js의 diagnose를 그대로 쓰고, 여기서는 화면에 그릴 값만 만든다. 모두 SI 단위.
import { MC } from '../../core/moist.js';

export const VN = 64, VL = 128e3, VX = 16e3, VH = 16e3; // 3차원 그림: 64³ 칸, 수평 128 km × 128 km (x는 −48~80 km, y는 −64~64 km), 높이 0~16 km

/**
 * 수평 단면 (길이 NH, 셀 중심): qr 고도 1 km의 빗물 혼합비 [kg/kg], w 고도 5 km [m/s], zeta 고도 5 km의 연직 와도 [1/s],
 * uh 상승류 헬리시티 (2~5 km, 명세 11의 식) [m²/s²], th 최하층(250 m)의 온위 섭동 [K], rain 누적 강수 [kg/m² = mm], u, v 고도 1 km [m/s] (움직이는 좌표 기준)
 */
export function slices(g, P, rain) {
  const { nx, ny, nz, dx, dy, dz, zc, base } = g, NH = nx * ny, [tm, , u, v, w, qv, , qr] = P;
  const at = (i, j) => ((i + nx) % nx) + nx * ((j + ny) % ny), lev = z => zc.findIndex(c => c > z) - 1; // z 바로 아래 셀 중심
  const k1 = lev(1000), k5 = lev(5000), kw = Math.round(5000 / dz), a1 = (1000 - zc[k1]) / dz, a5 = (5000 - zc[k5]) / dz;
  const o = { qr: new Float32Array(NH), w: new Float32Array(NH), zeta: new Float32Array(NH), uh: new Float32Array(NH), th: new Float32Array(NH), rain: Float32Array.from(rain), u: new Float32Array(NH), v: new Float32Array(NH) };
  const mix = (f, k, a, c) => (1 - a) * f[c + NH * k] + a * f[c + NH * (k + 1)];
  // 셀 중심 와도: 네 모서리의 ∂v/∂x − ∂u/∂y 평균 (u는 x면 i − ½, v는 y면 j − ½)
  const corner = (k, i, j) => { const c = NH * k; return (v[c + at(i, j)] - v[c + at(i - 1, j)]) / dx - (u[c + at(i, j)] - u[c + at(i, j - 1)]) / dy; };
  const zcen = (k, i, j) => 0.25 * (corner(k, i, j) + corner(k, i + 1, j) + corner(k, i, j + 1) + corner(k, i + 1, j + 1));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + nx * j;
    o.qr[c] = mix(qr, k1, a1, c); o.w[c] = w[c + NH * kw];
    o.zeta[c] = (1 - a5) * zcen(k5, i, j) + a5 * zcen(k5 + 1, i, j);
    o.th[c] = (tm[c] + base.thm[0]) / (1 + MC.er * qv[c]) - base.thd[0];
    const e = at(i + 1, j), n = at(i, j + 1);
    o.u[c] = 0.5 * (mix(u, k1, a1, c) + mix(u, k1, a1, e)); o.v[c] = 0.5 * (mix(v, k1, a1, c) + mix(v, k1, a1, n));
  }
  // UH = Σ max(w, 0) ζ Δz, 고도 2~5 km의 셀 중심 (physics.js diagnose와 같은 2Δ 중앙 차분)
  for (let k = 0; k < nz; k++) {
    if (!(zc[k] > 2e3 && zc[k] < 5e3)) continue; const c0 = NH * k;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = c0 + at(i, j), wc = 0.5 * (w[c] + w[c + NH]); if (wc <= 0) continue;
      const vc = q => 0.5 * (v[c0 + at(q, j)] + v[c0 + at(q, j + 1)]), ucn = q => 0.5 * (u[c0 + at(i, q)] + u[c0 + at(i + 1, q)]);
      o.uh[at(i, j)] += wc * ((vc(i + 1) - vc(i - 1)) / (2 * dx) - (ucn(j + 1) - ucn(j - 1)) / (2 * dy)) * dz;
    }
  }
  return o;
}

/** 구름물 + 빗물 혼합비 [kg/kg]의 3차원 장 (VN³, x가 가장 빠름). 수평은 칸 안 셀의 평균, 연직은 셀 중심 사이의 선형 보간 */
export function volume(g, P) {
  const { nx, ny, nz, dx, dz, zc } = g, NH = nx * ny, qc = P[6], qr = P[7], o = new Float32Array(VN ** 3);
  const m = Math.round(VL / VN / dx), i0 = nx / 2 - (VN * m) / 2 + Math.round(VX / dx), j0 = ny / 2 - (VN * m) / 2, lay = new Float32Array(VN * VN);
  const col = new Float32Array(nz * VN * VN); // 층마다 칸 평균
  for (let k = 0; k < nz; k++) { lay.fill(0);
    for (let b = 0; b < VN * m; b++) for (let a = 0; a < VN * m; a++) { const c = (i0 + a) + nx * (j0 + b) + NH * k; lay[((a / m) | 0) + VN * ((b / m) | 0)] += qc[c] + qr[c]; }
    for (let q = 0; q < VN * VN; q++) col[q + VN * VN * k] = lay[q] / (m * m); }
  for (let h = 0; h < VN; h++) {
    const z = (h + 0.5) * VH / VN, k = Math.max(0, Math.min(nz - 2, Math.floor(z / dz - 0.5))), a = Math.min(1, Math.max(0, (z - zc[k]) / dz));
    for (let q = 0; q < VN * VN; q++) o[q + VN * VN * h] = (1 - a) * col[q + VN * VN * k] + a * col[q + VN * VN * (k + 1)];
  }
  return o;
}
