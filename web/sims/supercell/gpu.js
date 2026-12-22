// 슈퍼셀: 3차원 습윤 완전 압축성 방정식을 그래픽카드(WebGPU, 단정밀도)에서 푼다. 명세 docs/specs/11-supercell.md
//
// 공통 솔버(web/core/solver.js, moist.js)의 x–z 알고리즘을 y 방향으로 넓히고, 셀 부피로 나눈 밀도 형태로 옮긴 것이다.
//   예측 변수  ρ′ = ρ_d − ρ̄_d, Θ′ = ρ_dθ_m − ρ̄_dθ̄_m, U, V, W = ρ_d(u, v, w), Q_v, Q_c, Q_r = ρ_d q
//   격자      Arakawa C. 스칼라는 셀 중심, U는 x면, V는 y면, W는 z면 (k = 0, …, NZ). x, y는 주기, 위·아래는 자유활강 벽
//   시간      RK3(Δt/3, Δt/2, Δt) + 음파 분할 (소단계 2, 3, 6). 수평 전진–후진, 연직 음해 삼중대각
//   이류      5차 풍상. 물은 소단계 평균 질량 플럭스로 나르고 마지막 RK 단계에 양수 제한자
//   난류      Smagorinsky (스텝 처음에 한 번), 미세물리 Kessler + 포화 조정 (스텝 끝)
// 커널마다 대응하는 2차원 코드의 함수 이름을 적었다. 이 파일은 화면을 모른다 (브라우저와 Node의 webgpu 패키지가 같이 쓴다).

const f32 = v => { const x = Math.fround(v); return Number.isFinite(x) ? (Number.isInteger(x) ? x.toFixed(1) : x.toPrecision(9)) : 'NaN'; };

// 버퍼의 장 번호
const S_ = { R: 0, TH: 1, U: 2, V: 3, W: 4, QV: 5, QC: 6, QR: 7 }; // S[8 + f]는 스텝 처음의 값
const P_ = { TM: 0, PP: 1, U: 2, V: 3, W: 4, QV: 5, QC: 6, QR: 7 }; // θ_m′, p′, u, v, w, q_v, q_c, q_r
export const SLOTS = { S: 16, P: 8, F: 5, T: 8, A: 8, M: 6 };

function wgsl(c) {
  const { nx, ny, nz, dx, dy, dz, dt } = c, L = (c.cs ?? 0.18) * Math.cbrt(dx * dy * dz);
  return /* wgsl */`
const NX = ${nx}i; const NY = ${ny}i; const NZ = ${nz}i; const NH = NX * NY; const N = NH * NZ; const NF = NH * (NZ + 1);
const DX = ${f32(dx)}; const DY = ${f32(dy)}; const DZ = ${f32(dz)}; const DT = ${f32(dt)};
const G = 9.81; const CP = 1004.0; const CV = 717.0; const RD = 287.0; const P0 = 100000.0; const GAM = ${f32(1004 / 717)}; const KAP = ${f32(287 / 1004)}; const CVCP = ${f32(717 / 1004)};
const RV = 461.5; const CPV = 1870.0; const CVV = ${f32(1870 - 461.5)}; const CPL = 4190.0; const LV1 = ${f32(2.501e6 + (4190 - 1870) * 273.15)}; const LV2 = ${f32(4190 - 1870)};
const EPS = ${f32(287 / 461.5)}; const ER = ${f32(461.5 / 287)}; const BETA = 0.55; const ALF = 0.45; const DIVD = 0.1; const PR = ${f32(1 / 3)}; const LL = ${f32(L * L)}; const NMSAT = 1e-10;
const KDIFF = ${f32(4 * dt * (1 / dx ** 2 + 1 / dy ** 2 + 1 / dz ** 2))};

struct Base { a: array<vec4f, 64>, b: array<vec4f, 64>, c: array<vec4f, 64> }
@group(0) @binding(0) var<uniform> B: Base;
@group(0) @binding(1) var<storage, read_write> S: array<f32>;   // 상태 (장 16개: 0~7 현재, 8~15 스텝 처음)
@group(0) @binding(2) var<storage, read_write> P: array<f32>;   // 원시 변수
@group(0) @binding(3) var<storage, read_write> F: array<f32>;   // 느린 경향 FR, FT, FU, FV, FW
@group(0) @binding(4) var<storage, read_write> T: array<f32>;   // 난류 경향 tU, tV, tW, tT, tQv, tQc, tQr, 그리고 K (w면)
@group(0) @binding(5) var<storage, read_write> A: array<f32>;   // 음파 소단계 rr, rt, ru, rv, rw, dp, dpd, cT
@group(0) @binding(6) var<storage, read_write> M: array<f32>;   // 평균 질량 플럭스 3개, 제한자 3개 (난류 계산 중에는 w면의 D², N_m²)
@group(0) @binding(7) var<storage, read_write> D: array<atomic<u32>>; // [0] 확산 수의 최대, [16, 16+NH) 누적 강수 [kg/m²], [16+NH, 16+2NH) 음수 보정으로 늘어난 물 [kg/m²]

fn rb(k: i32) -> f32 { return B.a[k].x; }   // ρ̄_d
fn thm(k: i32) -> f32 { return B.a[k].y; }  // θ̄_m
fn thdb(k: i32) -> f32 { return B.a[k].z; } // θ̄ (건조)
fn qvb(k: i32) -> f32 { return B.a[k].w; }
fn pb(k: i32) -> f32 { return B.b[k].x; }
fn qtb(k: i32) -> f32 { return B.b[k].y; }  // ρ̄_d q̄_t
fn u0(k: i32) -> f32 { return B.b[k].z; }   // 움직이는 좌표의 기본장 바람
fn v0(k: i32) -> f32 { return B.b[k].w; }
fn thmw(k: i32) -> f32 { return B.c[k].x; } // z면의 θ̄_m
fn alc(k: i32) -> f32 { return B.c[k].y; }  // 흡수층 계수 (셀 중심, z면)
fn alw(k: i32) -> f32 { return B.c[k].z; }
fn Thb(k: i32) -> f32 { return B.c[k].w; }  // Θ̄ = ρ̄_d θ̄_m

fn ix(i: i32, j: i32, k: i32) -> i32 { return ((i % NX) + NX) % NX + NX * ((((j % NY) + NY) % NY) + NY * k); }
fn km(k: i32) -> i32 { if (k < 0) { return -1 - k; } if (k >= NZ) { return 2 * NZ - 1 - k; } return k; } // 벽에서 거울 대칭
fn sl(f: i32, c: i32) -> f32 { return S[f * NF + c]; }
fn pl(f: i32, c: i32) -> f32 { return P[f * NF + c]; }
fn al(f: i32, c: i32) -> f32 { return A[f * NF + c]; }
fn rho(c: i32, k: i32) -> f32 { return rb(k) + S[c]; }
fn wP(i: i32, j: i32, k: i32) -> f32 { // w (z면). 벽 밖은 반대칭
  if (k < 0) { return -P[4 * NF + ix(i, j, -k)]; } if (k > NZ) { return -P[4 * NF + ix(i, j, 2 * NZ - k)]; } return P[4 * NF + ix(i, j, k)];
}
// (1 + x)^a − 1 의 5차 급수
fn ser(x: f32, a: f32) -> f32 { return a * x * (1.0 + (a - 1.0) / 2.0 * x * (1.0 + (a - 2.0) / 3.0 * x * (1.0 + (a - 3.0) / 4.0 * x * (1.0 + (a - 4.0) / 5.0 * x)))); }
// ln(a/b) = 2(y + y³/3), y = (a − b)/(a + b)
fn lnr(a: f32, b: f32) -> f32 { let y = (a - b) / (a + b); return 2.0 * (y + y * y * y / 3.0); }

// 5차 풍상 면 값 (solver.js f5): 면은 d와 e 사이, v는 면을 지나는 흐름
// 거울 쌍의 합(a + g, …)과 차(g − a, …)를 먼저 만들고 ob로 고정한다. 그래픽카드 컴파일러는 식을 재배열하므로 (서버 GPU에서 확인),
// 그대로 두면 거울상 입력 (−g, −f, −e, −d, −b, −a, −v)에서 비트 단위로 −f5가 나오지 않는다. 합은 부호만, 차는 값 그대로 바뀐다.
fn f5(a: f32, b: f32, d: f32, e: f32, f: f32, g: f32, v: f32) -> f32 {
  let cen = ob(37.0 * ob(d + e) - 8.0 * ob(b + f) + ob(a + g)); let up = ob(ob(g - a) - 5.0 * ob(f - b) + 10.0 * ob(e - d));
  return select(cen + up, cen - up, v >= 0.0) / 60.0;
}
// y 거울(j ↔ −j)에서 서로 바뀌는 두 항의 합과 차. 직선 호도그래프의 두 폭풍이 비트 단위로 거울상이 되게 한다 (CM1처럼).
// a + b는 교환법칙이 정확하지만, 그래픽카드 컴파일러가 a·b + c·d를 FMA로 합치면 어느 곱이 합쳐지는지에 따라 반올림이 달라진다.
// min, max를 거치면 FMA가 끼어들 수 없고 값은 반올림한 a + b와 같다.
// 괄호로 묶은 거울 쌍 ((a + c) + (b + d))도 컴파일러가 다시 묶을 수 있다 (Mesa llvmpipe에서 확인: txy의 K 평균이 104스텝에 대칭을 깼다). 그래서 쌍은 모두 sa로 더한다.
fn sa(a: f32, b: f32) -> f32 { return min(a, b) + max(a, b); }
fn df(a: f32, b: f32) -> f32 { return sa(a, -b); }
// 컴파일러가 꿰뚫어 보지 못하는 항등 함수: 실행 중에만 아는 0(B.a[63], nz ≤ 63이라 쓰지 않는 칸)과 비트 XOR
fn ob(x: f32) -> f32 { return bitcast<f32>(bitcast<u32>(x) ^ bitcast<u32>(B.a[63].w)); }
// P의 장 f에서 (i−1, i) 사이 면의 값 (x), (j−1, j) (y), (k−1, k) (z, 셀 중심 값은 거울 대칭)
fn fx5(f: i32, i: i32, j: i32, k: i32, v: f32) -> f32 { let o = f * NF; return f5(P[o + ix(i - 3, j, k)], P[o + ix(i - 2, j, k)], P[o + ix(i - 1, j, k)], P[o + ix(i, j, k)], P[o + ix(i + 1, j, k)], P[o + ix(i + 2, j, k)], v); }
fn fy5(f: i32, i: i32, j: i32, k: i32, v: f32) -> f32 { let o = f * NF; return f5(P[o + ix(i, j - 3, k)], P[o + ix(i, j - 2, k)], P[o + ix(i, j - 1, k)], P[o + ix(i, j, k)], P[o + ix(i, j + 1, k)], P[o + ix(i, j + 2, k)], v); }
fn fz5(f: i32, i: i32, j: i32, k: i32, v: f32) -> f32 { let o = f * NF; return f5(P[o + ix(i, j, km(k - 3))], P[o + ix(i, j, km(k - 2))], P[o + ix(i, j, km(k - 1))], P[o + ix(i, j, km(k))], P[o + ix(i, j, km(k + 1))], P[o + ix(i, j, km(k + 2))], v); }
fn fzw(i: i32, j: i32, k: i32, v: f32) -> f32 { return f5(wP(i, j, k - 3), wP(i, j, k - 2), wP(i, j, k - 1), wP(i, j, k), wP(i, j, k + 1), wP(i, j, k + 2), v); }

override STG: u32 = 0u;
fn sdt() -> f32 { if (STG == 0u) { return DT / 3.0; } if (STG == 1u) { return DT / 2.0; } return DT; }
fn sn() -> f32 { if (STG == 0u) { return 2.0; } if (STG == 1u) { return 3.0; } return 6.0; }

// ---------- 원시 변수 (solver.js _prim, moist.js _qprim) ----------
@compute @workgroup_size(256) fn prim(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  let r = rho(c, k);
  P[c] = (S[NF + c] - S[c] * thm(k)) / r;
  P[NF + c] = pb(k) * ser(S[NF + c] / Thb(k), GAM);
  P[2 * NF + c] = S[2 * NF + c] / (0.5 * (r + rho(ix(i - 1, j, k), k)));
  P[3 * NF + c] = S[3 * NF + c] / (0.5 * (r + rho(ix(i, j - 1, k), k)));
  if (k > 0) { P[4 * NF + c] = S[4 * NF + c] / (0.5 * (r + rho(c - NH, k - 1))); }
  for (var s = 5; s < 8; s++) { P[s * NF + c] = S[s * NF + c] / r; }
}

// ---------- 느린 경향 (solver.js _slow, moist.js _slow, _gamma)과 음파 소단계의 시작 (solver.js _stage 앞부분) ----------
@compute @workgroup_size(256) fn slow(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  let ce = ix(i + 1, j, k); let cw = ix(i - 1, j, k); let cn = ix(i, j + 1, k); let cs = ix(i, j - 1, k); let ct = c + NH;
  let Uc = sl(2, c); let Ue = sl(2, ce); let Vc = sl(3, c); let Vn = sl(3, cn); let Wc = sl(4, c); let Wt = sl(4, ct);
  // 질량
  F[c] = -((Ue - Uc) / DX + (Vn - Vc) / DY + (Wt - Wc) / DZ);
  // Θ: 기본장 θ̄_m의 수평 플럭스는 θ̄_m·∇U로 따로 계산한다 (같은 층에서 θ̄_m이 같으므로 식은 같다)
  var fzl = 0.0; if (k > 0) { fzl = Wc * (thmw(k) + fz5(0, i, j, k, Wc)); }
  var fzr = 0.0; if (k < NZ - 1) { fzr = Wt * (thmw(k + 1) + fz5(0, i, j, k + 1, Wt)); }
  var ft = -(thm(k) * ((Ue - Uc) / DX + (Vn - Vc) / DY) + (Ue * fx5(0, i + 1, j, k, Ue) - Uc * fx5(0, i, j, k, Uc)) / DX
    + df(Vn * fy5(0, i, j + 1, k, Vn), Vc * fy5(0, i, j, k, Vc)) / DY + (fzr - fzl) / DZ);
  let r = rho(c, k); let qv = sl(5, c) / r; let ql = (sl(6, c) + sl(7, c)) / r;
  let gm = (CP + CPV * qv + CPL * ql) / (CV + CVV * qv + CPL * ql);
  let dv = (pl(2, ce) - pl(2, c)) / DX + (pl(3, cn) - pl(3, c)) / DY + (pl(4, ct) - pl(4, c)) / DZ;
  F[NF + c] = ft + (Thb(k) + S[NF + c]) * (1.0 - gm / GAM) * dv + T[3 * NF + c];
  // U (x면 i): x 플럭스는 셀 중심, y 플럭스는 (x면, y면) 모서리, z 플럭스는 (x면, z면) 모서리
  {
    let Fa = 0.5 * (sl(2, cw) + Uc); let Fb = 0.5 * (Uc + Ue);
    let Ga = 0.5 * (sl(3, cw) + Vc); let Gb = 0.5 * (sl(3, ix(i - 1, j + 1, k)) + Vn);
    var za = 0.0; if (k > 0) { let h = 0.5 * (sl(4, cw) + Wc); za = h * fz5(2, i, j, k, h); }
    var zb = 0.0; if (k < NZ - 1) { let h = 0.5 * (sl(4, ix(i - 1, j, k + 1)) + Wt); zb = h * fz5(2, i, j, k + 1, h); }
    F[2 * NF + c] = -((Fb * fx5(2, i + 1, j, k, Fb) - Fa * fx5(2, i, j, k, Fa)) / DX + df(Gb * fy5(2, i, j + 1, k, Gb), Ga * fy5(2, i, j, k, Ga)) / DY + (zb - za) / DZ)
      - (pl(1, c) - pl(1, cw)) / DX + T[c];
  }
  // V (y면 j)
  {
    let Ha = 0.5 * (sl(3, cs) + Vc); let Hb = 0.5 * (Vc + Vn);
    let Ka = 0.5 * (sl(2, cs) + Uc); let Kb = 0.5 * (sl(2, ix(i + 1, j - 1, k)) + Ue);
    var za = 0.0; if (k > 0) { let h = 0.5 * (sl(4, cs) + Wc); za = h * fz5(3, i, j, k, h); }
    var zb = 0.0; if (k < NZ - 1) { let h = 0.5 * (sl(4, ix(i, j - 1, k + 1)) + Wt); zb = h * fz5(3, i, j, k + 1, h); }
    F[3 * NF + c] = -((Kb * fx5(3, i + 1, j, k, Kb) - Ka * fx5(3, i, j, k, Ka)) / DX + df(Hb * fy5(3, i, j + 1, k, Hb), Ha * fy5(3, i, j, k, Ha)) / DY + (zb - za) / DZ)
      - (pl(1, c) - pl(1, cs)) / DY + T[NF + c];
  }
  // W (z면 k, 벽 k = 0은 0): x, y 플럭스는 모서리, z 플럭스는 셀 중심
  if (k > 0) {
    let cb = c - NH;
    let Fa = 0.5 * (Uc + sl(2, cb)); let Fb = 0.5 * (Ue + sl(2, ix(i + 1, j, k - 1)));
    let Ga = 0.5 * (Vc + sl(3, cb)); let Gb = 0.5 * (Vn + sl(3, ix(i, j + 1, k - 1)));
    let Ha = 0.5 * (sl(4, cb) + Wc); let Hb = 0.5 * (Wc + Wt);
    let qa = sl(5, c) + sl(6, c) + sl(7, c) - qtb(k); let qb = sl(5, cb) + sl(6, cb) + sl(7, cb) - qtb(k - 1);
    F[4 * NF + c] = -((Fb * fx5(4, i + 1, j, k, Fb) - Fa * fx5(4, i, j, k, Fa)) / DX + df(Gb * fy5(4, i, j + 1, k, Gb), Ga * fy5(4, i, j, k, Ga)) / DY
      + (Hb * fzw(i, j, k + 1, Hb) - Ha * fzw(i, j, k, Ha)) / DZ)
      - (pl(1, c) - pl(1, cb)) / DZ - G * 0.5 * (S[c] + S[cb] + qa + qb) + T[2 * NF + c];
  }
  // 소단계 변수: 스텝 처음 상태와의 차이에서 출발한다
  let rt = sl(9, c) - sl(1, c);
  A[c] = sl(8, c) - sl(0, c); A[NF + c] = rt; A[2 * NF + c] = sl(10, c) - Uc; A[3 * NF + c] = sl(11, c) - Vc; A[4 * NF + c] = sl(12, c) - Wc;
  let cT = GAM * (pb(k) + pl(1, c)) / (Thb(k) + S[NF + c]);
  A[7 * NF + c] = cT; A[5 * NF + c] = cT * rt; A[6 * NF + c] = cT * rt;
  M[c] = 0.0; M[NF + c] = 0.0; M[2 * NF + c] = 0.0;
}

// ---------- 음파 소단계: 수평 운동량 (전진) ----------
@compute @workgroup_size(256) fn hor(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  let d = sdt() / sn(); let dpd = al(6, c);
  let ru = A[2 * NF + c] + d * (F[2 * NF + c] - (dpd - al(6, ix(i - 1, j, k))) / DX);
  let rv = A[3 * NF + c] + d * (F[3 * NF + c] - (dpd - al(6, ix(i, j - 1, k))) / DY);
  A[2 * NF + c] = ru; A[3 * NF + c] = rv; M[c] += ru; M[NF + c] += rv;
}

// ---------- 음파 소단계: 기둥마다 연직 음해 (후진) ----------
@compute @workgroup_size(64) fn col(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NH) { return; } let i = q % NX; let j = q / NX;
  let d = sdt() / sn(); let e = d * BETA; let C1 = (e / DZ) * (e / DZ); let C2 = G * e * e / (2.0 * DZ);
  var thf: array<f32, ${nz}>; var thz: array<f32, ${nz + 1}>; var Rs: array<f32, ${nz}>; var Ts: array<f32, ${nz}>;
  var cT: array<f32, ${nz}>; var dp: array<f32, ${nz}>; var rr: array<f32, ${nz}>; var wt: array<f32, ${nz + 1}>; var gm: array<f32, ${nz + 1}>;
  for (var k = 0; k < NZ; k++) { thf[k] = thm(k) + P[q + NH * k]; }
  thz[0] = 0.0; thz[NZ] = 0.0; for (var k = 1; k < NZ; k++) { thz[k] = 0.5 * (thf[k] + thf[k - 1]); }
  for (var k = 0; k < NZ; k++) {
    let c = q + NH * k; let ce = ix(i + 1, j, k); let cw = ix(i - 1, j, k); let cn = ix(i, j + 1, k); let cs = ix(i, j - 1, k);
    let tw = 0.5 * (thf[k] + thm(k) + P[cw]); let te = 0.5 * (thf[k] + thm(k) + P[ce]); let ts = 0.5 * (thf[k] + thm(k) + P[cs]); let tn = 0.5 * (thf[k] + thm(k) + P[cn]);
    let r0 = al(4, c); let r1 = al(4, c + NH); let uw = al(2, c); let ue = al(2, ce); let vs = al(3, c); let vn = al(3, cn);
    rr[k] = al(0, c); cT[k] = al(7, c); dp[k] = al(5, c);
    Rs[k] = rr[k] + d * (F[c] - (ue - uw) / DX - (vn - vs) / DY - ALF * (r1 - r0) / DZ);
    Ts[k] = al(1, c) + d * (F[NF + c] - (ue * te - uw * tw) / DX - df(vn * tn, vs * ts) / DY - ALF * (r1 * thz[k + 1] - r0 * thz[k]) / DZ);
  }
  wt[0] = 0.0; wt[NZ] = 0.0;
  for (var k = 1; k < NZ; k++) {
    let c = q + NH * k;
    let rhs = al(4, c) + d * F[4 * NF + c] - d / DZ * (BETA * (cT[k] * Ts[k] - cT[k - 1] * Ts[k - 1]) + ALF * (dp[k] - dp[k - 1]))
      - d * 0.5 * G * (BETA * (Rs[k] + Rs[k - 1]) + ALF * (rr[k] + rr[k - 1]));
    let lo = -(C1 * cT[k - 1] * thz[k - 1] - C2); let up = -(C1 * cT[k] * thz[k + 1] + C2); let di = 1.0 + C1 * (cT[k] + cT[k - 1]) * thz[k];
    var den = di; var prev = 0.0; if (k > 1) { den = di - lo * gm[k - 1]; prev = lo * wt[k - 1]; }
    gm[k] = select(up / den, 0.0, k == NZ - 1); wt[k] = (rhs - prev) / den;
  }
  for (var k = NZ - 2; k >= 1; k--) { wt[k] -= gm[k] * wt[k + 1]; }
  for (var k = 0; k < NZ; k++) {
    let c = q + NH * k;
    A[c] = Rs[k] - e * (wt[k + 1] - wt[k]) / DZ;
    let rt = Ts[k] - e * (wt[k + 1] * thz[k + 1] - wt[k] * thz[k]) / DZ; A[NF + c] = rt;
    let nd = cT[k] * rt; A[6 * NF + c] = nd + DIVD * (nd - dp[k]); A[5 * NF + c] = nd;
    if (k > 0) { M[2 * NF + c] += ALF * al(4, c) + BETA * wt[k]; A[4 * NF + c] = wt[k]; }
  }
}

// ---------- 물의 이류 (moist.js _stage, _limit): 소단계 평균 질량 플럭스와 단계 처음의 q ----------
fn wflux(s: i32, i: i32, j: i32, k: i32, ax: i32) -> f32 { // 면 (i, j, k)의 플럭스. ax 0: x, 1: y, 2: z (벽에서 0)
  let c = ix(i, j, k); let n = sn();
  if (ax == 0) { let f = sl(2, c) + M[c] / n; return f * fx5(s, i, j, k, f); }
  if (ax == 1) { let f = sl(3, c) + M[NF + c] / n; return f * fy5(s, i, j, k, f); }
  if (k == 0 || k == NZ) { return 0.0; } let f = sl(4, c) + M[2 * NF + c] / n; return f * fz5(s, i, j, k, f);
}
@compute @workgroup_size(256) fn wlim(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  for (var s = 0; s < 3; s++) {
    let out = DT * ((max(wflux(5 + s, i + 1, j, k, 0), 0.0) + max(-wflux(5 + s, i, j, k, 0), 0.0)) / DX + (max(wflux(5 + s, i, j + 1, k, 1), 0.0) + max(-wflux(5 + s, i, j, k, 1), 0.0)) / DY
      + (max(wflux(5 + s, i, j, k + 1, 2), 0.0) + max(-wflux(5 + s, i, j, k, 2), 0.0)) / DZ);
    let have = sl(13 + s, c) + DT * min(T[(4 + s) * NF + c], 0.0);
    M[(3 + s) * NF + c] = select(1.0, max(have, 0.0) / out, out > have);
  }
}
fn lim(s: i32, f: f32, up: i32, dn: i32) -> f32 { if (STG != 2u) { return f; } return f * select(M[(3 + s) * NF + dn], M[(3 + s) * NF + up], f > 0.0); }
@compute @workgroup_size(256) fn wadv(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH; let dt = sdt();
  for (var s = 0; s < 3; s++) {
    let xw = lim(s, wflux(5 + s, i, j, k, 0), ix(i - 1, j, k), c); let xe = lim(s, wflux(5 + s, i + 1, j, k, 0), c, ix(i + 1, j, k));
    let ys = lim(s, wflux(5 + s, i, j, k, 1), ix(i, j - 1, k), c); let yn = lim(s, wflux(5 + s, i, j + 1, k, 1), c, ix(i, j + 1, k));
    var zb = 0.0; if (k > 0) { zb = lim(s, wflux(5 + s, i, j, k, 2), c - NH, c); }
    var zt = 0.0; if (k < NZ - 1) { zt = lim(s, wflux(5 + s, i, j, k + 1, 2), c, c + NH); }
    S[(5 + s) * NF + c] = sl(13 + s, c) + dt * (T[(4 + s) * NF + c] - ((xe - xw) / DX + df(yn, ys) / DY + (zt - zb) / DZ));
  }
}

// ---------- 단계 끝: 소단계 변화를 더한다 ----------
@compute @workgroup_size(256) fn add(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let k = c / NH;
  S[c] += A[c]; S[NF + c] += A[NF + c]; S[2 * NF + c] += A[2 * NF + c]; S[3 * NF + c] += A[3 * NF + c];
  if (k > 0) { S[4 * NF + c] += A[4 * NF + c]; }
}

// 스텝 처음의 상태를 보관한다 (W는 z면 NZ까지)
@compute @workgroup_size(256) fn save(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= NF) { return; }
  for (var f = 0; f < 8; f++) { S[(8 + f) * NF + c] = S[f * NF + c]; }
}

// ---------- 난류 (moist.js _turb, _ksmag: CM1 꼴, K는 w면): 스텝 처음에 한 번 ----------
fn uP(i: i32, j: i32, k: i32) -> f32 { return P[2 * NF + ix(i, j, km(k))]; }
fn vP(i: i32, j: i32, k: i32) -> f32 { return P[3 * NF + ix(i, j, km(k))]; }
fn s13(i: i32, j: i32, k: i32) -> f32 { if (k == 0 || k == NZ) { return 0.0; } return (uP(i, j, k) - uP(i, j, k - 1)) / DZ + (wP(i, j, k) - wP(i - 1, j, k)) / DX; }
fn s23(i: i32, j: i32, k: i32) -> f32 { if (k == 0 || k == NZ) { return 0.0; } return (vP(i, j, k) - vP(i, j, k - 1)) / DZ + (wP(i, j, k) - wP(i, j - 1, k)) / DY; }
fn s12(i: i32, j: i32, k: i32) -> f32 { return (uP(i, j, k) - uP(i, j - 1, k)) / DY + (vP(i, j, k) - vP(i - 1, j, k)) / DX; }
fn thd(c: i32, k: i32) -> f32 { return (thm(k) + P[c]) / (1.0 + ER * P[5 * NF + c]); } // 건조 온위 (전체 값)
fn qt(c: i32) -> f32 { return P[5 * NF + c] + P[6 * NF + c] + P[7 * NF + c]; }
fn esat(tk: f32, p: f32) -> f32 { return min(611.2 * exp(17.67 * (tk - 273.15) / (tk - 29.65)), 0.5 * p); }
fn qsat(p: f32, tk: f32) -> f32 { let e = esat(tk, p); return EPS * e / (p - e); }
fn lat(tk: f32) -> f32 { return LV1 - LV2 * tk; }
fn tabs(c: i32, k: i32) -> vec2f { let p = pb(k) + P[NF + c]; return vec2f(p, thd(c, k) * pow(p / P0, KAP)); } // (p, T)
fn kw(c: i32) -> f32 { return T[7 * NF + c]; } // w 고도의 K (CM1 배치). 면 색인
fn kof(c: i32) -> f32 { return 0.5 * (T[7 * NF + c] + T[7 * NF + c + NH]); } // 셀 중심 = 위아래 면의 평균
fn uxs(i: i32, j: i32, k: i32) -> f32 { return (uP(i + 1, j, k) - uP(i, j, k)) / DX; }
fn vys(i: i32, j: i32, k: i32) -> f32 { return (vP(i, j + 1, k) - vP(i, j, k)) / DY; }
fn wzs(i: i32, j: i32, k: i32) -> f32 { return (wP(i, j, k + 1) - wP(i, j, k)) / DZ; }
fn s12q(i: i32, j: i32, k: i32) -> f32 { let f = s12(i, j, k); let h = s12(i + 1, j, k); let f2 = s12(i, j + 1, k); let h2 = s12(i + 1, j + 1, k); return 0.25 * (sa(f * f, f2 * f2) + sa(h * h, h2 * h2)); }
fn tT(c: i32, k: i32) -> f32 { let p = pb(k) + P[NF + c]; return thd(c, k) * pow(p / P0, KAP); }
fn thv(c: i32, k: i32) -> f32 { return thd(c, k) * (1.0 + P[5 * NF + c] / EPS) / (1.0 + qt(c)); }
@compute @workgroup_size(256) fn turbK(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= NF) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  if (k == 0 || k == NZ) { T[7 * NF + c] = 0.0; M[3 * NF + c] = 0.0; M[4 * NF + c] = 0.0; return; }
  let lo = ix(i, j, k - 1);
  let t11 = 0.5 * (pow(uxs(i, j, k - 1), 2.0) + pow(uxs(i, j, k), 2.0)); let t22 = 0.5 * (pow(vys(i, j, k - 1), 2.0) + pow(vys(i, j, k), 2.0)); let t33 = 0.5 * (pow(wzs(i, j, k - 1), 2.0) + pow(wzs(i, j, k), 2.0));
  let t12 = 0.5 * (s12q(i, j, k - 1) + s12q(i, j, k));
  let a = s13(i, j, k); let b = s13(i + 1, j, k); let d = s23(i, j, k); let e = s23(i, j + 1, k);
  let D2 = 2.0 * (t11 + t22 + t33) + t12 + 0.5 * (a * a + b * b) + 0.5 * sa(d * d, e * e);
  // N_m² (CM1 calcnm, 얼음 없음): 면 아래위 셀
  var n2 = G * log(thv(c, k) / thv(lo, k - 1)) / DZ;
  let pa = 0.5 * (pb(k - 1) + P[NF + lo] + pb(k) + P[NF + c]); let ta = 0.5 * (tT(lo, k - 1) + tT(c, k));
  let qta = 0.5 * (qt(lo) + qt(c)); let qvc = 0.5 * (P[5 * NF + lo] + max(P[6 * NF + lo], 0.0) + P[5 * NF + c] + max(P[6 * NF + c], 0.0));
  let qs = qsat(pa, ta); let ql = max(qvc - qs, 0.0);
  if (ql > NMSAT) {
    let qv = max(qvc - ql, 0.0); let cpml = CP + CPV * qv + CPL * ql; let lh = LV1 - LV2 * ta;
    let drdt = 17.67 * (273.15 - 29.65) * qs / ((ta - 29.65) * (ta - 29.65));
    let gm = G * (1.0 + qta) * (1.0 + lh * qs / (RD * ta)) / (cpml + lh * drdt);
    n2 = G * ((log(tT(c, k) / tT(lo, k - 1)) / DZ + gm / ta) * (1.0 + ta * drdt / (EPS + qs)) - log((1.0 + qt(c)) / (1.0 + qt(lo))) / DZ);
  }
  let K = LL * sqrt(max(D2 - n2 / PR, 0.0));
  T[7 * NF + c] = K; M[3 * NF + c] = D2; M[4 * NF + c] = n2;
  atomicMax(&D[0], bitcast<u32>(K * KDIFF));
}
fn txy(i: i32, j: i32, k: i32) -> f32 { // (x면 i, y면 j) 모서리
  let a = ix(i - 1, j - 1, k); let b = ix(i, j - 1, k); let c = ix(i - 1, j, k); let d = ix(i, j, k);
  return 0.25 * (sa(rho(a, k), rho(c, k)) + sa(rho(b, k), rho(d, k))) * 0.25 * (sa(kof(a), kof(c)) + sa(kof(b), kof(d))) * s12(i, j, k); // 거울 쌍 (a, c), (b, d)
}
fn txz(i: i32, j: i32, k: i32) -> f32 { // (x면 i, z면 k) 모서리. K는 w 고도의 두 기둥 평균
  if (k == 0 || k == NZ) { return 0.0; } let a = ix(i - 1, j, k - 1); let b = ix(i, j, k - 1); let c = ix(i - 1, j, k); let d = ix(i, j, k);
  return 0.25 * (rho(a, k - 1) + rho(b, k - 1) + rho(c, k) + rho(d, k)) * 0.5 * (kw(c) + kw(d)) * s13(i, j, k);
}
fn tyz(i: i32, j: i32, k: i32) -> f32 {
  if (k == 0 || k == NZ) { return 0.0; } let a = ix(i, j - 1, k - 1); let b = ix(i, j, k - 1); let c = ix(i, j - 1, k); let d = ix(i, j, k);
  return 0.25 * (sa(rho(a, k - 1), rho(b, k - 1)) + sa(rho(c, k), rho(d, k))) * 0.5 * sa(kw(c), kw(d)) * s23(i, j, k); // 거울 쌍 (a, b), (c, d)
}
fn txx(i: i32, j: i32, k: i32) -> f32 { let c = ix(i, j, k); return 2.0 * rho(c, k) * kof(c) * (uP(i + 1, j, k) - uP(i, j, k)) / DX; }
fn tyy(i: i32, j: i32, k: i32) -> f32 { let c = ix(i, j, k); return 2.0 * rho(c, k) * kof(c) * (vP(i, j + 1, k) - vP(i, j, k)) / DY; }
fn tzz(i: i32, j: i32, k: i32) -> f32 { let c = ix(i, j, k); return 2.0 * rho(c, k) * kof(c) * (wP(i, j, k + 1) - wP(i, j, k)) / DZ; }
fn scal(f: i32, i: i32, j: i32, k: i32) -> f32 { // 장 f(0: 건조 θ, 5~7: q)의 난류 플럭스 발산
  let c = ix(i, j, k); let rc = rho(c, k); let kc = kof(c);
  var phi = array<f32, 7>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0); // c, w, e, s, n, b, t
  var cc = array<i32, 7>(c, ix(i - 1, j, k), ix(i + 1, j, k), ix(i, j - 1, k), ix(i, j + 1, k), ix(i, j, max(k - 1, 0)), ix(i, j, min(k + 1, NZ - 1)));
  var kk = array<i32, 7>(k, k, k, k, k, max(k - 1, 0), min(k + 1, NZ - 1));
  for (var m = 0; m < 7; m++) { if (f == 0) { phi[m] = thd(cc[m], kk[m]); } else { phi[m] = P[f * NF + cc[m]]; } }
  var tm = array<f32, 5>(0.0, 0.0, 0.0, 0.0, 0.0);
  for (var m = 1; m < 5; m++) {
    let h = select(DY, DX, m < 3);
    tm[m] = 0.5 * (rc + rho(cc[m], k)) * 0.5 * (kc + kof(cc[m])) / PR * (phi[m] - phi[0]) / (h * h);
  }
  var o = (tm[1] + tm[2]) + sa(tm[3], tm[4]); // 남북 항은 거울 쌍
  if (k > 0) { o += 0.5 * (rc + rho(cc[5], k - 1)) * kw(c) / PR * (phi[5] - phi[0]) / (DZ * DZ); }
  if (k < NZ - 1) { o += 0.5 * (rc + rho(cc[6], k + 1)) * kw(c + NH) / PR * (phi[6] - phi[0]) / (DZ * DZ); }
  return o;
}
@compute @workgroup_size(256) fn turbT(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  T[c] = (txx(i, j, k) - txx(i - 1, j, k)) / DX + df(txy(i, j + 1, k), txy(i, j, k)) / DY + (txz(i, j, k + 1) - txz(i, j, k)) / DZ;
  T[NF + c] = (txy(i + 1, j, k) - txy(i, j, k)) / DX + df(tyy(i, j, k), tyy(i, j - 1, k)) / DY + (tyz(i, j, k + 1) - tyz(i, j, k)) / DZ;
  if (k > 0) { T[2 * NF + c] = (txz(i + 1, j, k) - txz(i, j, k)) / DX + df(tyz(i, j + 1, k), tyz(i, j, k)) / DY + (tzz(i, j, k) - tzz(i, j, k - 1)) / DZ; }
  let qv = P[5 * NF + c]; let tq = scal(5, i, j, k);
  T[3 * NF + c] = (1.0 + ER * qv) * scal(0, i, j, k) + thd(c, k) * ER * tq;
  T[4 * NF + c] = tq; T[5 * NF + c] = scal(6, i, j, k); T[6 * NF + c] = scal(7, i, j, k);
}

// ---------- 스텝 뒤의 기둥 물리 (moist.js _physics, _pdef, _fall, kessler, satadj): 기둥마다 한 스레드 ----------
fn vrain(r: f32, q: f32) -> f32 { if (q > 1e-12) { return 14.34 * pow(r * q, 0.1346) * sqrt(1.15 / r); } return 0.0; }
@compute @workgroup_size(64) fn phys(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NH) { return; }
  var made = 0.0;
  // 음수 보정: 기둥의 음수를 0으로 하고 같은 기둥의 양수를 줄인다. 기둥 전체가 모자라면 0으로 둔다 (그만큼 물이 는다)
  for (var s = 5; s < 8; s++) {
    var neg = 0.0; var pos = 0.0;
    for (var k = 0; k < NZ; k++) { let v = S[s * NF + q + NH * k]; if (v < 0.0) { neg += v; } else { pos += v; } }
    if (neg < 0.0) {
      if (pos + neg >= 0.0) { let f = (pos + neg) / pos; for (var k = 0; k < NZ; k++) { let o = s * NF + q + NH * k; S[o] = select(S[o] * f, 0.0, S[o] < 0.0); } }
      else { made -= (pos + neg) * DZ; for (var k = 0; k < NZ; k++) { S[s * NF + q + NH * k] = 0.0; } }
    }
  }
  // 빗물 낙하: 1차 풍상, 낙하 속도는 처음 값, 기둥의 쿠랑 수가 1 이하가 되게 나눈다
  var vt: array<f32, ${nz}>; var cr = 0.0;
  for (var k = 0; k < NZ; k++) { let c = q + NH * k; let r = rho(c, k); vt[k] = vrain(r, S[7 * NF + c] / r); cr = max(cr, vt[k] * DT / DZ); }
  var rain = 0.0;
  if (cr > 0.0) {
    let nf = floor(cr + 1.0); let d = DT / nf;
    for (var n = 0.0; n < nf; n += 1.0) {
      var up = 0.0; // 위 면의 플럭스
      for (var k = NZ - 1; k >= 0; k--) { let o = 7 * NF + q + NH * k; let lo = vt[k] * max(S[o], 0.0); S[o] += d * (up - lo) / DZ; up = lo; }
      rain += d * up;
    }
  }
  // 셀마다 Kessler와 포화 조정 (등적), 변화량으로 Θ를 고친다. 그다음 흡수층의 θ 완화
  for (var k = 0; k < NZ; k++) {
    let c = q + NH * k; let r = rho(c, k); let Th = Thb(k) + S[NF + c];
    let p = pb(k) * (1.0 + ser(S[NF + c] / Thb(k), GAM));
    var qv = S[5 * NF + c] / r; var qc = S[6 * NF + c] / r; var qr = S[7 * NF + c] / r; let q0 = qv;
    let T0 = Th / r / (1.0 + ER * qv) * pow(p / P0, KAP); var dT = 0.0; var ch = false;
    { // Kessler (CM1 kessler)
      var ka = 0.0; if (qc > 0.0) { ka = max(1e-3 * (qc - 1e-3), 0.0); }
      var kc = 0.0; if (qc > 0.0 && qr > 0.0) { kc = 2.2 * qc * pow(qr, 0.875); }
      var ke = 0.0; var qs = 0.0;
      if (qr > 0.0) { qs = qsat(p, T0); if (qv < qs) { let rq = r * qr; ke = (1.6 + 30.3922 * pow(rq, 0.2046)) * (1.0 - qv / qs) * pow(rq, 0.525) / ((2.03e4 + 9.584e6 / (qs * p)) * r); } }
      var ar = ka * DT; var crr = kc * DT; var er = ke * DT;
      if (er > 0.0) { er = min(er, qr); if (qv + er > qs) { er = qs - qv; } }
      if (ar + crr > qc) { let s = ar + crr; ar = qc * ar / s; crr = qc * crr / s; }
      if (ar + crr != 0.0 || er != 0.0) { ch = true; }
      qv += er; qc -= ar + crr; qr += ar + crr - er;
      if (er > 0.0) { dT -= er * (lat(T0) - RV * T0) / (CV + CVV * qv + CPL * (qc + qr)); }
    }
    { // 포화 조정 (CM1 satadj, eqtset = 2). t₁과 c_vml은 조정 전 상태로 한 번 정한다
      var Tn = T0 + dT; var pp = r * (RD + RV * qv) * Tn; var qs = qsat(pp, Tn);
      if (qc > 1e-12 || qv > qs) {
        ch = true;
        let t1 = (lat(Tn) - RV * Tn) / (CV + CVV * qv + CPL * (qc + qr)); let d1 = t1 * 17.67 * 243.5;
        for (var n = 0; n < 8; n++) {
          var dq = (qs - qv) / (1.0 + d1 * qs / ((Tn - 29.65) * (Tn - 29.65)));
          dq = min(dq, qc); if (qv + dq < 1e-20) { dq = 1e-20 - qv; }
          qv += dq; qc -= dq; dT -= dq * t1; Tn = T0 + dT; pp = r * (RD + RV * qv) * Tn;
          if (abs(dq * t1) <= 1e-4) { break; }
          qs = qsat(pp, Tn);
        }
      }
    }
    if (ch) {
      let Rm = RD + RV * q0; let dl = (Rm * dT + RV * (qv - q0) * (T0 + dT)) / (Rm * T0);
      S[NF + c] += Th * ser(dl, CVCP);
      S[5 * NF + c] = r * qv; S[6 * NF + c] = r * qc; S[7 * NF + c] = r * qr;
    }
    let a = DT * alc(k);
    if (a > 0.0) { let tp = (S[NF + c] - S[c] * thm(k)) / r; S[NF + c] -= a / (1.0 + a) * r * (tp - thdb(k) * ER * (qv - qvb(k))); }
  }
  atomicStore(&D[16 + q], bitcast<u32>(bitcast<f32>(atomicLoad(&D[16 + q])) + rain));
  atomicStore(&D[16 + NH + q], bitcast<u32>(bitcast<f32>(atomicLoad(&D[16 + NH + q])) + made));
}

// 흡수층의 운동량 완화 (moist.js _damp): u, v는 기본장 바람, w는 0으로
@compute @workgroup_size(256) fn damp(@builtin(global_invocation_id) g: vec3u) {
  let c = i32(g.x); if (c >= N) { return; } let i = c % NX; let j = (c / NX) % NY; let k = c / NH;
  let a = DT * alc(k);
  if (a > 0.0) {
    let r = rho(c, k);
    // 증분으로 쓴다: (U + aU₀)/(1 + a)는 a가 작은 흡수층 바닥에서 단정밀도의 반올림이 쌓여 바람이 표류한다
    let f = a / (1.0 + a);
    S[2 * NF + c] -= f * (S[2 * NF + c] - 0.5 * (r + rho(ix(i - 1, j, k), k)) * u0(k));
    S[3 * NF + c] -= f * (S[3 * NF + c] - 0.5 * (r + rho(ix(i, j - 1, k), k)) * v0(k));
  }
  let b = DT * alw(k); if (k > 0 && b > 0.0) { S[4 * NF + c] -= b / (1.0 + b) * S[4 * NF + c]; }
}
`;
}

/** 그래픽카드 장치를 연다 (저장 버퍼 바인딩 128 MB). 없으면 null */
export async function device(gpu) {
  const ad = await gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return null;
  const want = { maxStorageBufferBindingSize: 134217728, maxBufferSize: 268435456, maxStorageBuffersPerShaderStage: 8 };
  const req = {}; for (const [k, v] of Object.entries(want)) { if (ad.limits[k] < v) return null; req[k] = v; }
  return ad.requestDevice({ requiredLimits: req });
}

export class Storm {
  /**
   * dev: GPUDevice. g: { nx, ny, nz, dx, dy, dz, dt, base } — base는 층마다의 기본장 (physics.js의 base()):
   * { rho, thm, thd, qv, p, qt, u0, v0 (셀 중심, 길이 nz), thmw, alw (z면, 길이 nz+1), alc (셀 중심) }
   */
  constructor(dev, g) {
    const { nx, ny, nz } = g; if (nz > 63) throw new Error('nz ≤ 63');
    const NH = nx * ny, NF = NH * (nz + 1), N = NH * nz, U = GPUBufferUsage, ST = U.STORAGE | U.COPY_SRC | U.COPY_DST;
    Object.assign(this, { dev, g, NH, NF, N, n: 0, t: 0 });
    const buf = (bytes, use = ST) => dev.createBuffer({ size: bytes, usage: use });
    this.b = { B: buf(3 * 64 * 16, U.UNIFORM | U.COPY_DST) };
    for (const [k, n] of Object.entries(SLOTS)) this.b[k] = buf(4 * n * NF);
    this.b.D = buf(4 * (16 + 2 * NH));
    const bs = g.base, B = new Float32Array(3 * 64 * 4);
    for (let k = 0; k <= nz; k++) {
      const kc = Math.min(k, nz - 1), o = 4 * k;
      if (k < nz) { B.set([bs.rho[k], bs.thm[k], bs.thd[k], bs.qv[k]], o); B.set([bs.p[k], bs.qt[k], bs.u0[k], bs.v0[k]], 256 + o); }
      B.set([bs.thmw[k], k < nz ? bs.alc[kc] : 0, bs.alw[k], k < nz ? bs.rho[k] * bs.thm[k] : 0], 512 + o);
    }
    dev.queue.writeBuffer(this.b.B, 0, B);
    const ent = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }, ...[1, 2, 3, 4, 5, 6, 7].map(b => ({ binding: b, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }))];
    const lay = dev.createBindGroupLayout({ entries: ent }), mod = dev.createShaderModule({ code: wgsl(g) }), pl = dev.createPipelineLayout({ bindGroupLayouts: [lay] });
    this.mod = mod;
    this.bg = dev.createBindGroup({ layout: lay, entries: ['B', 'S', 'P', 'F', 'T', 'A', 'M', 'D'].map((k, i) => ({ binding: i, resource: { buffer: this.b[k] } })) });
    const pipe = (entryPoint, constants = {}) => dev.createComputePipeline({ layout: pl, compute: { module: mod, entryPoint, constants } });
    const st = name => [0, 1, 2].map(STG => pipe(name, { STG }));
    this.p = { prim: pipe('prim'), slow: pipe('slow'), hor: st('hor'), col: st('col'), wlim: pipe('wlim', { STG: 2 }), wadv: st('wadv'), add: pipe('add'), save: pipe('save'), turbK: pipe('turbK'), turbT: pipe('turbT'), phys: pipe('phys'), damp: pipe('damp') };
    const nc = Math.ceil(N / 256), nq = Math.ceil(NH / 64);
    this.wg = { prim: nc, slow: nc, hor: nc, col: nq, wlim: nc, wadv: nc, add: nc, save: Math.ceil(NF / 256), turbK: Math.ceil(NF / 256), turbT: nc, phys: nq, damp: nc };
  }

  /** 계산 단계를 한 compute pass에 넣는다. run(이름, 단계) */
  pass(f) {
    const e = this.dev.createCommandEncoder(), c = e.beginComputePass(); c.setBindGroup(0, this.bg);
    const run = (name, s) => { const p = this.p[name]; c.setPipeline(Array.isArray(p) ? p[s] : p); c.dispatchWorkgroups(this.wg[name]); };
    f(run); c.end(); this.dev.queue.submit([e.finish()]);
  }

  /** 초기 상태 (길이 8·NF의 Float32Array: ρ′, Θ′, U, V, W, Q_v, Q_c, Q_r)를 넣고 원시 변수를 구한다. 시간과 누적 강수를 처음으로 */
  load(state) {
    const { dev, b, NF } = this; if (state.length !== 8 * NF) throw new Error('상태의 길이');
    dev.queue.writeBuffer(b.S, 0, state);
    for (const k of ['P', 'F', 'T', 'A', 'M', 'D']) dev.queue.writeBuffer(b[k], 0, new Uint8Array(b[k].size));
    this.pass(run => run('prim')); this.n = 0; this.t = 0;
  }

  /** 한 스텝의 계산 순서 (moist.js step) */
  encode(run) {
    run('save'); run('turbK'); run('turbT');
    for (const s of [0, 1, 2]) {
      run('slow');
      for (let m = 0; m < [2, 3, 6][s]; m++) { run('hor', s); run('col', s); }
      if (s === 2) run('wlim');
      run('wadv', s); run('add'); run('prim');
    }
    run('phys'); run('damp'); run('prim');
  }

  /** n 스텝 적분 */
  step(n = 1) { this.pass(run => { for (let i = 0; i < n; i++) this.encode(run); }); this.n += n; this.t = this.n * this.g.dt; }

  /** 버퍼 k의 장들을 읽는다 (slots: 장 번호 목록). 장마다 길이 NF의 Float32Array */
  async read(k, slots) {
    const { dev, NF } = this, bytes = 4 * NF * slots.length, rd = dev.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = dev.createCommandEncoder();
    slots.forEach((s, m) => e.copyBufferToBuffer(this.b[k], 4 * NF * s, rd, 4 * NF * m, 4 * NF));
    dev.queue.submit([e.finish()]); await rd.mapAsync(GPUMapMode.READ); const a = new Float32Array(rd.getMappedRange().slice(0)); rd.unmap(); rd.destroy();
    return slots.map((_, m) => a.subarray(m * NF, (m + 1) * NF));
  }
  /** 진단 버퍼: 확산 수의 최대, 누적 강수 [kg/m²], 음수 보정으로 는 물 [kg/m²] (기둥마다) */
  async diag(reset = true) {
    const { dev, NH } = this, bytes = 4 * (16 + 2 * NH), rd = dev.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = dev.createCommandEncoder();
    e.copyBufferToBuffer(this.b.D, 0, rd, 0, bytes); dev.queue.submit([e.finish()]); await rd.mapAsync(GPUMapMode.READ);
    const a = rd.getMappedRange().slice(0); rd.unmap(); rd.destroy(); const f = new Float32Array(a);
    if (reset) dev.queue.writeBuffer(this.b.D, 0, new Uint32Array([0]));
    return { kdiff: f[0], rain: f.subarray(16, 16 + NH), made: f.subarray(16 + NH, 16 + 2 * NH) };
  }
  /** 버퍼 k의 장 slot에 값을 쓴다 (시험용) */
  write(k, slot, data) { this.dev.queue.writeBuffer(this.b[k], 4 * this.NF * slot, data); }
  destroy() { for (const b of Object.values(this.b)) b.destroy(); }
}
export { S_, P_ };
