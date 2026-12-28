// 빌딩풍 솔버(gpu.js)의 WGSL 코드. main: 이류·응력·투영·통계, mgsl: 압력의 다중격자. 명세: docs/specs/22-building-wind.md
// 식과 격자의 설명은 gpu.js의 머리말에 있다. 이 파일은 셰이더의 글자만 만들고 그래픽카드를 부르지 않는다.
/** X 버퍼(작은 표와 경계면 값)의 자리 */
export function layout(s, rm = 1) { // s.nw: 지면 부근의 보조 응력(명세 22b)을 넣을 때만 그 표의 자리를 더한다
  const { nx, ny, nz } = s, NP = ny * nz, NH = nx * ny, o = { G: 0 }; let q = 64;
  const put = (k, n) => { o[k] = q; q += n; };
  put('DX', nx); put('DY', ny); put('DZ', nz);
  put('IN', 3 * NP);   // 유입면의 u, v, w
  put('OUT', 3 * NP);  // 유출면의 u: 지금 값, 시간 단계 처음 값, 새 값
  put('EM', 3 * NP);   // 선행 영역이 내보내는 면
  put('PS', 3 * NH);   // 기둥별 부분합
  put('IN0', rm > 1 ? 3 * NP / (rm * rm) : 0); // 거친 선행 영역의 면 (본 영역의 간격이 그 1/rm일 때, B8)
  put('MX', 4 * nz + 1); // 유입 합성(B7): 평균 풍속 분포 nz개, 유입면의 층별 y 평균 3nz개, 변동의 배수
  for (let a = 0; a < 3; a++) { put(`W${a}0`, 22 * [nx, ny, nz][a]); put(`W${a}1`, 22 * [nx, ny, nz][a]); }
  if (s.nw) { put('NL', 2 * nz); put('NH', 2 * nx); put('NG', 2 * NH); }
  o.size = q; return o;
}

/**
 * 보조 응력 (명세 22b): 셀 p의 아랫면(지면에서 k번째 면, k ≥ 1)을 지나는 수평 성분 a의 응력. 운동량을 아래로 나르는 쪽이 +.
 * 꼴 F: C g b Λ² |ū| ū_a (ū_a Δu_a > 0인 곳만), 꼴 V: C g b Λ κ |ū| Δu_a / ln(z_k/z_{k−1}). b = r² exp(2 − 2r), r = z_f/(ζ_m Δ_h)
 */
const aux = (s, o) => s.nw ? /* wgsl */`
fn nwb(a: i32, p: vec3i) -> f32 { let r = X[${o.NL} + 2 * p.z] * X[${o.NH} + a * NX + p.x]; return r * r * exp(2.0 - 2.0 * r) * X[${o.NG} + a * NH + p.x + NX * p.y] * X[${o.NL} + 2 * p.z + 1]; }
fn nws(a: i32, p: vec3i) -> f32 {
  if (p.z < 1 || p.z >= NZ) { return 0.0; } let lo = p - e(2); if (fstate(a, p) != 1u || fstate(a, lo) != 1u) { return 0.0; }
  let ea = e(a); let et = e(1 - a); let u1 = vel(a, p); let u0 = vel(a, lo); let m = 0.5 * (u0 + u1);
  let v = 0.125 * (vel(1 - a, p) + vel(1 - a, p + et) + vel(1 - a, p - ea) + vel(1 - a, p - ea + et) + vel(1 - a, lo) + vel(1 - a, lo + et) + vel(1 - a, lo - ea) + vel(1 - a, lo - ea + et));
  let c = nwb(a, p) * sqrt(m * m + v * v);
  ${s.nw.form === 'F' ? 'if (m * (u1 - u0) <= 0.0) { return 0.0; } return c * m;' : 'return c * (u1 - u0);'}
}
` : '';

export const main = (s, o, rm = 1) => /* wgsl */`
// 셀 번호: 작업 묶음이 한 방향 한도(65,535)를 넘으면 둘째 방향으로 접는다 (한 줄은 32,768묶음 × 256)
fn cell(g: vec3u) -> i32 { return i32(g.x + g.y * 8388608u); }

const NX: i32 = ${s.nx}; const NY: i32 = ${s.ny}; const NZ: i32 = ${s.nz}; const NH: i32 = ${s.nx * s.ny}; const N: i32 = ${s.N}; const NP: i32 = ${s.ny * s.nz};
const PERX: bool = ${s.perx}; const SHIFT: i32 = ${s.shift};
const ODX: i32 = ${o.DX}; const ODY: i32 = ${o.DY}; const ODZ: i32 = ${o.DZ}; const OIN: i32 = ${o.IN}; const OOUT: i32 = ${o.OUT}; const OEM: i32 = ${o.EM}; const OPS: i32 = ${o.PS}; const OIN0: i32 = ${o.IN0}; const RM: i32 = ${rm}; const OMX: i32 = ${o.MX};
struct Par { dt: f32, nu: f32, fx: f32, fy: f32, z0g: f32, z0b: f32, uc: f32, les: f32, wall: u32, emit: u32, refc: u32, gwall: u32 }
@group(0) @binding(0) var<uniform> P: Par;
@group(0) @binding(1) var<storage, read_write> U: array<f32>; // 0~2 u, v, w. 3~5 시간 단계 처음의 값
@group(0) @binding(2) var<storage, read_write> F: array<f32>; // 0~8 이류 플럭스 (성분 a를 방향 b로: 3a + b), 9~11 응력의 발산. 0~2는 모서리의 속도 기울기 합에도 잠시 쓴다
@group(0) @binding(3) var<storage, read_write> A: array<f32>; // 0 ν_t, 1 혼합 길이², 2 φ, 3 표지, 4~6 낮은 쪽 면의 전도도
@group(0) @binding(4) var<storage, read_write> K: array<f32>; // 0 탐색 방향 p, 1 A p
@group(0) @binding(5) var<storage, read_write> R: array<f32>; // 잔차
@group(0) @binding(6) var<storage, read_write> Z: array<f32>; // 전처리한 잔차
@group(0) @binding(7) var<storage, read_write> X: array<f32>; // 작은 표: 0~63 스칼라, 격자 간격, 경계면, 부분합, 재구성 가중값
@group(0) @binding(8) var<storage, read_write> S: array<f32>; // 시간 합: u, v, w (면), 수평 풍속, u², v², w², uw (셀 중심), vw, u·v 검사체적 아랫면의 아격자·벽 응력
override STG: u32 = 0u; override FIRST: bool = false;
fn cdt() -> f32 { return P.dt * select(select(1.0, 0.5, STG == 1u), 1.0 / 3.0, STG == 0u); }
fn e(a: i32) -> vec3i { return vec3i(i32(a == 0), i32(a == 1), i32(a == 2)); }
fn pos(c: i32) -> vec3i { return vec3i(c % NX, (c / NX) % NY, c / NH); }
fn my(j: i32) -> i32 { return ((j % NY) + NY) % NY; }
fn inside(p: vec3i) -> bool { return p.z >= 0 && p.z < NZ && (PERX || (p.x >= 0 && p.x < NX)); }
// 주기 경계를 감은 셀 번호 (inside(p)일 때만). x의 주기 경계는 y로 SHIFT칸 어긋나게 잇는다
fn cid(p: vec3i) -> i32 {
  var i = p.x; var j = p.y;
  if (PERX) { if (i < 0) { i += NX; j -= SHIFT; } else if (i >= NX) { i -= NX; j += SHIFT; } }
  return i + NX * (my(j) + NY * p.z);
}
fn flg(p: vec3i) -> u32 { if (!inside(p)) { return 0u; } return u32(A[3 * N + cid(p)]); }
fn fluid(p: vec3i) -> bool { return ((flg(p) >> 18u) & 1u) == 1u; }
fn sol(p: vec3i) -> f32 { return select(1.0, 0.0, fluid(p)); }
// 셀 p의 낮은 쪽 a면: 0 닫힘, 1 열림, 2 유입면
fn fstate(a: i32, p: vec3i) -> u32 {
  if (!inside(p)) { return 0u; } let f = flg(p);
  if (!PERX && a == 0 && p.x == 0) { return 2u * ((f >> 18u) & 1u); }
  return (f >> u32(19 + a)) & 1u;
}
// 속도 성분 a (셀 p의 낮은 쪽 면). 지면 아래와 윗면 위는 0, 유출면의 u는 X, 그 밖의 열린 경계 밖은 가장 가까운 값
fn vel(a: i32, p: vec3i) -> f32 {
  if (p.z < 0 || p.z >= NZ) { return 0.0; }
  var q = p;
  if (!PERX) { if (q.x >= NX) { if (a == 0) { return X[OOUT + my(q.y) + NY * q.z]; } q.x = NX - 1; } if (q.x < 0) { q.x = 0; } }
  return U[a * N + cid(q)];
}
fn dw(a: i32, p: vec3i) -> f32 {
  if (a == 0) { var i = p.x; if (PERX) { i = ((i % NX) + NX) % NX; } else { i = clamp(i, 0, NX - 1); } return X[ODX + i]; }
  if (a == 1) { return X[ODY + my(p.y)]; }
  return X[ODZ + clamp(p.z, 0, NZ - 1)];
}
fn dist(a: i32, p: vec3i) -> f32 { return 0.5 * (dw(a, p - e(a)) + dw(a, p)); }
fn wof(b: i32, stag: bool) -> i32 {
  if (b == 0) { return select(${o.W00}, ${o.W01}, stag); } if (b == 1) { return select(${o.W10}, ${o.W11}, stag); } return select(${o.W20}, ${o.W21}, stag);
}
fn sq(x: f32) -> f32 { return x * x; }
${aux(s, o)}
@compute @workgroup_size(256) fn save(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; }
  for (var a = 0; a < 3; a++) { U[(3 + a) * N + c] = U[a * N + c]; }
  let p = pos(c); if (!PERX && p.x == NX - 1) { let q = p.y + NY * p.z; X[OOUT + NP + q] = X[OOUT + q]; }
}

// ── 아격자 응력과 벽 응력 ─────────────────────────────────────────────────────────────
// 벽의 종류 (지면 gwall, 건물 wall): 0 미끄럼, 1 점착, 2 로그 법칙. gr: 지면인가
// 벽면 위의 ∂u/∂n (벽에서 멀어지는 쪽이 +): 로그 법칙의 첫 속도점 기울기 u/[d₁ ln(d₁/z₀)], 점착 벽 u/d₁, 미끄럼 벽 0
fn wgrad(u: f32, d1: f32, gr: bool) -> f32 {
  let m = select(P.wall, P.gwall, gr);
  if (m == 2u) { return u / (d1 * log(d1 / select(P.z0b, P.z0g, gr))); } if (m == 1u) { return u / d1; } return 0.0;
}
// 벽이 주는 힘 −c u의 계수 c: 로그 법칙 κ²|u_t|/ln²(d₁/z₀), 점착 벽 ν/d₁
fn wcoef(ut: f32, d1: f32, gr: bool) -> f32 {
  let m = select(P.wall, P.gwall, gr);
  if (m == 2u) { let l = log(d1 / select(P.z0b, P.z0g, gr)); return 0.16 * ut / (l * l); } if (m == 1u) { return P.nu / d1; } return 0.0;
}
// 셀 p의 낮은 a·낮은 b 모서리에서 ∂u_a/∂x_b
fn grad(a: i32, b: i32, p: vec3i) -> f32 {
  if (!PERX && b == 0 && p.x == 0) { return 0.0; }
  let ea = e(a); let lo = p - e(b); let sh = fstate(a, p); let sl = fstate(a, lo);
  if (sh != 0u && sl != 0u) { return (vel(a, p) - vel(a, lo)) / dist(b, p); }
  if (sh != 0u) {
    if (!fluid(lo) && !fluid(lo - ea)) { return wgrad(vel(a, p), 0.5 * dw(b, p), b == 2 && lo.z < 0); }
    return vel(a, p) / dist(b, p);
  }
  if (sl != 0u) {
    if (!fluid(p) && !fluid(p - ea)) { return -wgrad(vel(a, lo), 0.5 * dw(b, lo), false); }
    return -vel(a, lo) / dist(b, p);
  }
  return 0.0;
}
@compute @workgroup_size(256) fn strain(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  F[c] = grad(0, 1, p) + grad(1, 0, p); F[N + c] = grad(0, 2, p) + grad(2, 0, p); F[2 * N + c] = grad(1, 2, p) + grad(2, 1, p);
}
fn dget(sl: i32, p: vec3i) -> f32 { var q = p; if (q.z >= NZ) { return 0.0; } if (!PERX && q.x >= NX) { q.x = NX - 1; } return F[sl * N + cid(q)]; }
@compute @workgroup_size(256) fn nut(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  if (!fluid(p)) { A[c] = 0.0; return; }
  var s2 = 0.0;
  for (var a = 0; a < 3; a++) { s2 += 2.0 * sq((vel(a, p + e(a)) - vel(a, p)) / dw(a, p)); }
  for (var a = 0; a < 2; a++) { for (var b = a + 1; b < 3; b++) {
    let sl = a + b - 1; let ea = e(a); let eb = e(b);
    s2 += 0.25 * (sq(dget(sl, p)) + sq(dget(sl, p + ea)) + sq(dget(sl, p + eb)) + sq(dget(sl, p + ea + eb)));
  } }
  A[c] = P.nu + P.les * A[N + c] * sqrt(s2);
}
fn nuc(p: vec3i) -> vec2f { if (fluid(p)) { return vec2f(A[cid(p)], 1.0); } return vec2f(0.0); }
// 모서리의 ν_t: 둘레 네 셀 가운데 유체 셀의 평균
fn nue(a: i32, b: i32, p: vec3i) -> f32 { let ea = e(a); let eb = e(b); let s = nuc(p) + nuc(p - ea) + nuc(p - eb) + nuc(p - ea - eb); return s.x / max(s.y, 1.0); }
fn tn(a: i32, p: vec3i) -> f32 { if (!fluid(p)) { return 0.0; } return 2.0 * A[cid(p)] * (vel(a, p + e(a)) - vel(a, p)) / dw(a, p); }
@compute @workgroup_size(256) fn stress(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  for (var a = 0; a < 3; a++) {
    var t = 0.0;
    if (fstate(a, p) == 1u) {
      let ea = e(a); let ua = U[a * N + c];
      t = (tn(a, p) - tn(a, p - ea)) / dist(a, p);
      for (var b = 0; b < 3; b++) {
        if (b == a) { continue; }
        let eb = e(b); let et = e(3 - a - b); let sl = a + b - 1; let db = dw(b, p);
        let ut = sqrt(sq(ua) + sq(0.25 * (vel(3 - a - b, p) + vel(3 - a - b, p + et) + vel(3 - a - b, p - ea) + vel(3 - a - b, p - ea + et))));
        var tlo = 0.0;
        if (PERX || b != 0 || p.x > 0) {
          let n = 0.5 * (sol(p - eb) + sol(p - ea - eb));
          tlo = (1.0 - n) * nue(a, b, p) * F[sl * N + c] + n * wcoef(ut, 0.5 * db, b == 2 && p.z == 0) * ua;
        }
        var thi = 0.0; let ph = p + eb;
        if (!(b == 2 && ph.z >= NZ) && (PERX || b != 0 || ph.x < NX)) {
          let n = 0.5 * (sol(ph) + sol(ph - ea));
          thi = (1.0 - n) * nue(a, b, ph) * F[sl * N + cid(ph)] - n * wcoef(ut, 0.5 * db, false) * ua;
        }
        t += (thi - tlo) / db;
${s.nw ? '        if (a < 2 && b == 2) { t += (nws(a, ph) - nws(a, p)) / db; }\n' : ''}      }
    }
    F[(9 + a) * N + c] = t;
  }
}

// ── 이류 ──────────────────────────────────────────────────────────────────────────
// a = b: 셀 중심의 플럭스 (칸 −1 = 이 셀의 낮은 쪽 면, 칸 0 = 높은 쪽 면). a ≠ b: 낮은 a·낮은 b 모서리의 플럭스 (칸 −1 = b 방향 앞 셀, 칸 0 = 이 셀)
@compute @workgroup_size(256) fn flux(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c); let f = u32(A[3 * N + c]);
  for (var a = 0; a < 3; a++) { for (var b = 0; b < 3; b++) {
    let ea = e(a); let eb = e(b); let ord = (f >> u32(2 * (3 * a + b))) & 3u; var fl = 0.0; var adv = 0.0;
    if (a == b) { adv = 0.5 * (vel(a, p) + vel(a, p + ea)); }
    else { let w0 = dw(a, p - ea); let w1 = dw(a, p); adv = (w0 * vel(b, p - ea) + w1 * vel(b, p)) / (w0 + w1); }
    if (!PERX && b == 0 && a != 0 && p.x == 0) { fl = adv * X[OIN + a * NP + p.y + NY * p.z]; }
    else if (ord > 0u) {
      let o = select(0, 1, a == b); let t = wof(b, a == b) + 22 * p[b]; var v = 0.0;
      if (ord == 3u) { let w = t + select(6, 0, adv > 0.0); for (var l = 0; l < 6; l++) { v += X[w + l] * vel(a, p + (l - 3 + o) * eb); } }
      else if (ord == 2u) { let w = t + select(16, 12, adv > 0.0); for (var l = 0; l < 4; l++) { v += X[w + l] * vel(a, p + (l - 2 + o) * eb); } }
      else { v = X[t + 20] * vel(a, p + (o - 1) * eb) + X[t + 21] * vel(a, p + o * eb); }
      fl = adv * v;
    }
    F[(3 * a + b) * N + c] = fl;
  } }
}

// 유출면: 대류 경계 조건으로 새 값을 구한다 (역류는 0)
@compute @workgroup_size(64) fn outflow(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let p = vec3i(NX - 1, q % NY, q / NY);
  var un = 0.0;
  if (fluid(p)) { un = max(X[OOUT + NP + q] - cdt() * P.uc * (X[OOUT + q] - U[cid(p)]) / X[ODX + NX - 1], 0.0); }
  X[OOUT + 2 * NP + q] = un;
}
// 유입량과 유출량, 유출면에 곱할 수
@compute @workgroup_size(1) fn qsum() {
  var qi = 0.0; var qo = 0.0;
  for (var k = 0; k < NZ; k++) { for (var j = 0; j < NY; j++) { let ar = X[ODY + j] * X[ODZ + k]; qi += ar * X[OIN + j + NY * k]; qo += ar * X[OOUT + 2 * NP + j + NY * k]; } }
  X[4] = qi; X[5] = qo; X[6] = select(1.0, qi / qo, qo > 0.0);
}
@compute @workgroup_size(64) fn qfix(@builtin(global_invocation_id) g: vec3u) { let q = i32(g.x); if (q >= NP) { return; } X[OOUT + q] = X[OOUT + 2 * NP + q] * X[6]; }

// 예측: û = uⁿ + cΔt (이류 + 응력 + 구동력)
@compute @workgroup_size(256) fn pred(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  for (var a = 0; a < 3; a++) {
    let st = fstate(a, p); var val = 0.0;
    if (st == 2u) { val = X[OIN + p.y + NY * p.z]; }
    else if (st == 1u) {
      let ea = e(a);
      var t = -(F[4 * a * N + c] - F[4 * a * N + cid(p - ea)]) / dist(a, p);
      for (var b = 0; b < 3; b++) {
        if (b == a) { continue; }
        let ph = p + e(b); var hi = 0.0;
        if (b == 2 && ph.z >= NZ) { hi = 0.0; }
        else if (!PERX && b == 0 && ph.x >= NX) { let w0 = dw(a, p - ea); let w1 = dw(a, p); hi = (w0 * vel(0, ph - ea) + w1 * vel(0, ph)) / (w0 + w1) * U[a * N + c]; }
        else { hi = F[(3 * a + b) * N + cid(ph)]; }
        t -= (hi - F[(3 * a + b) * N + c]) / dw(b, p);
      }
      t += F[(9 + a) * N + c] + select(select(0.0, P.fy, a == 1), P.fx, a == 0);
      val = U[(3 + a) * N + c] + cdt() * t;
    }
    U[a * N + c] = val;
  }
}

// ── 압력 ──────────────────────────────────────────────────────────────────────────
fn chi(a: i32, p: vec3i) -> f32 { let q = p + e(a); if (!inside(q)) { return 0.0; } return A[(4 + a) * N + cid(q)]; }
fn phi(p: vec3i) -> f32 { if (!inside(p)) { return 0.0; } return A[2 * N + cid(p)]; }
fn kp(p: vec3i) -> f32 { if (!inside(p)) { return 0.0; } return K[cid(p)]; }
// 우변 −∇·û/(cΔt) (부피 적분)에서 A φ를 뺀 잔차. (A φ)_c = Σ 전도도 (φ_c − φ_이웃)
@compute @workgroup_size(256) fn rhs(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  if (!fluid(p)) { R[c] = 0.0; return; }
  let dx = dw(0, p); let dy = dw(1, p); let dz = dw(2, p); var r = 0.0; let f0 = A[2 * N + c];
  for (var a = 0; a < 3; a++) {
    let ea = e(a); let ar = select(select(dx * dy, dx * dz, a == 1), dy * dz, a == 0);
    r -= ar * (vel(a, p + ea) - vel(a, p)) / cdt();
    r -= A[(4 + a) * N + c] * (f0 - phi(p - ea)) + chi(a, p) * (f0 - phi(p + ea));
  }
  R[c] = r;
}
@compute @workgroup_size(64) fn ap(@builtin(global_invocation_id) g: vec3u) {
  let h = i32(g.x); if (h >= NH) { return; } var s = 0.0;
  for (var k = 0; k < NZ; k++) {
    let c = h + NH * k; let p = pos(c); var r = 0.0; let f0 = K[c];
    for (var a = 0; a < 3; a++) { let ea = e(a); r += A[(4 + a) * N + c] * (f0 - kp(p - ea)) + chi(a, p) * (f0 - kp(p + ea)); }
    K[N + c] = r; s += f0 * r;
  }
  X[OPS + h] = s;
}
fn psum() -> f32 { var s = 0.0; for (var h = 0; h < NH; h++) { s += X[OPS + h]; } return s; }
@compute @workgroup_size(1) fn scal1() { let d = psum(); X[1] = d; X[2] = select(0.0, X[0] / d, d > 0.0); }
// 잔차의 상수 성분을 뺀다. 연산자의 영공간(상수)은 A p로 줄일 수 없어 반올림 오차로 생긴 성분이 남고, 전처리를 거치며 되풀이마다 커진다
@compute @workgroup_size(64) fn rsum(@builtin(global_invocation_id) g: vec3u) {
  let h = i32(g.x); if (h >= NH) { return; } var s = 0.0; var m = 0.0;
  for (var k = 0; k < NZ; k++) { let c = h + NH * k; if (fluid(pos(c))) { s += R[c]; m += 1.0; } }
  X[OPS + h] = s; X[OPS + NH + h] = m;
}
@compute @workgroup_size(1) fn rmean() { var m = 0.0; for (var h = 0; h < NH; h++) { m += X[OPS + NH + h]; } X[12] = psum() / max(m, 1.0); }
@compute @workgroup_size(256) fn rfix(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } if (fluid(pos(c))) { R[c] -= X[12]; }
}
@compute @workgroup_size(256) fn xr(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } A[2 * N + c] += X[2] * K[c]; R[c] -= X[2] * K[N + c];
}
@compute @workgroup_size(64) fn dotrz(@builtin(global_invocation_id) g: vec3u) {
  let h = i32(g.x); if (h >= NH) { return; } var s = 0.0; var q = 0.0;
  for (var k = 0; k < NZ; k++) { let c = h + NH * k; s += R[c] * Z[c]; q += R[c] * R[c]; }
  X[OPS + h] = s; X[OPS + NH + h] = q;
}
@compute @workgroup_size(1) fn scal2() {
  let d = psum(); X[3] = select(0.0, d / X[0], !FIRST && X[0] > 0.0); X[0] = d;
  var q = 0.0; for (var h = 0; h < NH; h++) { q += X[OPS + NH + h]; } X[11] = q;
}
@compute @workgroup_size(256) fn pupd(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } if (FIRST) { K[c] = Z[c]; } else { K[c] = Z[c] + X[3] * K[c]; }
}
@compute @workgroup_size(256) fn proj(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c); let f0 = A[2 * N + c];
  for (var a = 0; a < 3; a++) { if (fstate(a, p) == 1u) { U[a * N + c] -= cdt() * (f0 - phi(p - e(a))) / dist(a, p); } }
}
@compute @workgroup_size(1) fn pin() { X[7] = A[2 * N + i32(P.refc)]; }
@compute @workgroup_size(256) fn unpin(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } if (fluid(pos(c))) { A[2 * N + c] -= X[7]; }
}

// ── 진단, 통계, 경계면 ─────────────────────────────────────────────────────────────────
// 기둥마다 쿠랑 수의 합, 확산 수, |Σ면 A u| Δt / V의 최댓값
@compute @workgroup_size(64) fn diag(@builtin(global_invocation_id) g: vec3u) {
  let h = i32(g.x); if (h >= NH) { return; } var cf = 0.0; var df = 0.0; var dv = 0.0;
  for (var k = 0; k < NZ; k++) {
    let c = h + NH * k; let p = pos(c); if (!fluid(p)) { continue; }
    let d = vec3f(dw(0, p), dw(1, p), dw(2, p)); var cc = 0.0; var div = 0.0;
    for (var a = 0; a < 3; a++) { let lo = vel(a, p); let hi = vel(a, p + e(a)); cc += max(abs(lo), abs(hi)) / d[a]; div += (hi - lo) / d[a]; }
    cf = max(cf, cc * P.dt); dv = max(dv, abs(div) * P.dt);
    df = max(df, 4.0 * A[c] * P.dt * (1.0 / (d.x * d.x) + 1.0 / (d.y * d.y) + 1.0 / (d.z * d.z)));
  }
  X[OPS + h] = cf; X[OPS + NH + h] = df; X[OPS + 2 * NH + h] = dv;
}
@compute @workgroup_size(1) fn diag2() {
  var m = vec3f(0.0); for (var h = 0; h < NH; h++) { m = max(m, vec3f(X[OPS + h], X[OPS + NH + h], X[OPS + 2 * NH + h])); }
  X[8] = m.x; X[9] = m.y; X[10] = m.z;
}
// 수평 성분 u_a (a = 0, 1) 검사체적의 아랫면을 지나는 아격자 응력 ν_t(∂u_a/∂z + ∂w/∂x_a) 또는 벽 응력 (stress의 tlo와 같은 식). 아래로 가는 운동량 플럭스가 +
fn tlow(a: i32, p: vec3i) -> f32 {
  if (fstate(a, p) != 1u) { return 0.0; }
  let ea = e(a); let et = e(1 - a); let ez = e(2); let ua = U[a * N + cid(p)];
  let ut = sqrt(sq(ua) + sq(0.25 * (vel(1 - a, p) + vel(1 - a, p + et) + vel(1 - a, p - ea) + vel(1 - a, p - ea + et))));
  let n = 0.5 * (sol(p - ez) + sol(p - ea - ez));
  return (1.0 - n) * nue(a, 2, p) * (grad(a, 2, p) + grad(2, a, p)) + n * wcoef(ut, 0.5 * dw(2, p), p.z == 0) * ua${s.nw ? ' + nws(a, p)' : ''};
}
@compute @workgroup_size(256) fn stats(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= N) { return; } let p = pos(c);
  let u = 0.5 * (vel(0, p) + vel(0, p + e(0))); let v = 0.5 * (vel(1, p) + vel(1, p + e(1))); let w = 0.5 * (vel(2, p) + vel(2, p + e(2)));
  S[c] += U[c]; S[N + c] += U[N + c]; S[2 * N + c] += U[2 * N + c]; S[3 * N + c] += sqrt(u * u + v * v);
  S[4 * N + c] += u * u; S[5 * N + c] += v * v; S[6 * N + c] += w * w; S[7 * N + c] += u * w; S[8 * N + c] += v * w;
  S[9 * N + c] += tlow(0, p); S[10 * N + c] += tlow(1, p);
}
// 거친 선행 영역의 면을 고운 유입면에 그대로 옮긴다 (고운 칸은 자기를 품은 거친 칸의 값)
@compute @workgroup_size(64) fn refine(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let c = (q % NY) / RM + (NY / RM) * ((q / NY) / RM); let n0 = NP / (RM * RM);
  for (var a = 0; a < 3; a++) { X[OIN + a * NP + q] = X[OIN0 + a * n0 + c]; }
}
// 유입 합성 (풍동 실험 비교, B7): 유입면의 값을 (주어진 평균 풍속 분포) + s × (층별 y 평균을 뺀 변동)으로 바꾼다
@compute @workgroup_size(64) fn mixmean(@builtin(global_invocation_id) g: vec3u) {
  let k = i32(g.x); if (k >= NZ) { return; }
  for (var a = 0; a < 3; a++) { var m = 0.0; for (var j = 0; j < NY; j++) { m += X[OIN + a * NP + j + NY * k]; } X[OMX + (1 + a) * NZ + k] = m / f32(NY); }
}
@compute @workgroup_size(64) fn mixapply(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let k = q / NY; let s = X[OMX + 4 * NZ];
  for (var a = 0; a < 3; a++) { var base = 0.0; if (a == 0) { base = X[OMX + k]; } X[OIN + a * NP + q] = base + s * (X[OIN + a * NP + q] - X[OMX + (1 + a) * NZ + k]); }
}
// x = emit번째 칸의 낮은 쪽 면의 값을 내보낸다 (본 영역의 유입면으로 복사된다). u는 그 면에 있고(emit), v와 w는 칸의 평균이므로 flux와 같은 5차 상류 재구성으로 면의 값을 구한다(emitvw). RK 부단계마다 emitvw는 flux 앞에서, emit은 투영 뒤에 돈다 (명세 22b)
@compute @workgroup_size(64) fn emit(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let c = i32(P.emit) + NX * q;
  X[OEM + q] = U[c];
}
@compute @workgroup_size(64) fn emitvw(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let c = i32(P.emit) + NX * q; let p = pos(c);
  for (var a = 1; a < 3; a++) { var v = 0.0;
    if (fstate(a, p) != 0u) {
      let w0 = dw(a, p - e(a)); let w1 = dw(a, p); let adv = (w0 * vel(0, p - e(a)) + w1 * vel(0, p)) / (w0 + w1);
      let w = wof(0, false) + 22 * p.x + select(6, 0, adv > 0.0); for (var l = 0; l < 6; l++) { v += X[w + l] * vel(a, p + (l - 3) * e(0)); }
    }
    X[OEM + a * NP + q] = v;
  }
}
`;

// 다중격자의 한 단계. 평활: 두 색으로 나눈 z-선 가우스–자이델. 축소: 잔차의 합. 보간: 조각 상수
export const mgsl = maxz => /* wgsl */`
fn cell(g: vec3u) -> i32 { return i32(g.x + g.y * 8388608u); }
struct Lv { n: vec3i, perx: i32, nc: vec3i, shift: i32 }
@group(0) @binding(0) var<uniform> L: Lv;
@group(0) @binding(1) var<storage, read> C: array<f32>;        // 낮은 쪽 면의 전도도 (x, y, z)
@group(0) @binding(2) var<storage, read_write> E: array<f32>;  // 해
@group(0) @binding(3) var<storage, read_write> R: array<f32>;  // 우변
@group(0) @binding(4) var<storage, read_write> EC: array<f32>; // 거친 단계의 해
@group(0) @binding(5) var<storage, read_write> RC: array<f32>; // 거친 단계의 우변
@group(0) @binding(6) var<storage, read> M: array<i32>;        // 부모 번호 (x, y, z), 자식의 시작 번호 (x, y, z)
override COLOR: i32 = 0; override FIRST: bool = false;
fn nn() -> i32 { return L.n.x * L.n.y * L.n.z; }
// 이웃 셀 번호 (없으면 −1). x의 주기 경계는 y로 shift칸 어긋난다
fn nb(i: i32, j: i32, k: i32) -> i32 {
  if (k < 0 || k >= L.n.z) { return -1; } var a = i; var b = j;
  if (a < 0) { if (L.perx == 0) { return -1; } a += L.n.x; b -= L.shift; } else if (a >= L.n.x) { if (L.perx == 0) { return -1; } a -= L.n.x; b += L.shift; }
  b = ((b % L.n.y) + L.n.y) % L.n.y;
  return a + L.n.x * (b + L.n.y * k);
}
fn cf(a: i32, c: i32) -> f32 { if (c < 0) { return 0.0; } return C[a * nn() + c]; }
fn ev(c: i32) -> f32 { if (c < 0) { return 0.0; } return E[c]; }
// 수평 이웃의 기여 Σ 전도도 × 해, 그리고 수평 전도도의 합
fn hor(i: i32, j: i32, k: i32, c: i32) -> vec2f {
  let w = nb(i - 1, j, k); let ea = nb(i + 1, j, k); let s = nb(i, j - 1, k); let n = nb(i, j + 1, k);
  let cw = cf(0, c) * f32(w >= 0); let ce = cf(0, ea); let cs = cf(1, c); let cn = cf(1, n);
  return vec2f(cw * ev(w) + ce * ev(ea) + cs * ev(s) + cn * ev(n), cw + ce + cs + cn);
}
// 기둥 h의 삼중대각 풀이 (수평 이웃의 값은 지금 것을 쓴다). first: 해가 0에서 시작
fn line(h: i32, first: bool) {
  let nh = L.n.x * L.n.y; let i = h % L.n.x; let j = h / L.n.x;
  var cp: array<f32, ${maxz}>; var dp: array<f32, ${maxz}>; let nz = L.n.z; let N2 = 2 * nn();
  for (var k = 0; k < nz; k++) {
    let c = h + nh * k; let hv = hor(i, j, k, c); let lo = C[N2 + c]; var up = 0.0; if (k + 1 < nz) { up = C[N2 + c + nh]; }
    let dg = hv.y + lo + up; var r = R[c]; if (!first) { r += hv.x; }
    if (dg <= 0.0) { cp[k] = 0.0; dp[k] = 0.0; continue; }
    var m = dg; var q = r;
    if (k > 0) { m -= lo * cp[k - 1]; q += lo * dp[k - 1]; }
    cp[k] = up / m; dp[k] = q / m;
  }
  var x = 0.0;
  for (var k = nz - 1; k >= 0; k--) { x = dp[k] + cp[k] * x; E[h + nh * k] = x; }
}
@compute @workgroup_size(64) fn relax(@builtin(global_invocation_id) g: vec3u) {
  let h = i32(g.x); let nh = L.n.x * L.n.y; if (h >= nh) { return; }
  if ((((h % L.n.x) + (h / L.n.x)) & 1) != COLOR) { return; }
  line(h, FIRST);
}
// 거친 셀의 우변 = 자식 셀 잔차의 합
@compute @workgroup_size(64) fn coarsen(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x + g.y * 2097152u); let ncx = L.nc.x; let ncy = L.nc.y; if (q >= ncx * ncy * L.nc.z) { return; } // 한 줄은 32,768묶음 × 64
  let I = q % ncx; let J = (q / ncx) % ncy; let Kc = q / (ncx * ncy);
  let ox = L.n.x + L.n.y + L.n.z; let oy = ox + ncx + 1; let oz = oy + ncy + 1; let nh = L.n.x * L.n.y; let N2 = 2 * nn();
  var s = 0.0;
  for (var k = M[oz + Kc]; k < M[oz + Kc + 1]; k++) { for (var j = M[oy + J]; j < M[oy + J + 1]; j++) { for (var i = M[ox + I]; i < M[ox + I + 1]; i++) {
    let c = i + L.n.x * (j + L.n.y * k); let hv = hor(i, j, k, c); let lo = C[N2 + c]; var up = 0.0; var eu = 0.0; var el = 0.0;
    if (k + 1 < L.n.z) { up = C[N2 + c + nh]; eu = E[c + nh]; } if (k > 0) { el = E[c - nh]; }
    s += R[c] - ((hv.y + lo + up) * E[c] - hv.x - lo * el - up * eu);
  } } }
  RC[q] = s;
}
// 가장 거친 단계에서 상수 성분을 뺀다 (노이만·주기 문제의 영공간). WHICH 0: 우변, 1: 해. 풀이 앞뒤에 모두 빼므로 전처리가 대칭으로 남는다
override WHICH: i32 = 0;
@compute @workgroup_size(1) fn demean() {
  let n = nn(); let nh = L.n.x * L.n.y; var s = 0.0; var m = 0.0;
  for (var c = 0; c < n; c++) {
    let i = c % L.n.x; let j = (c / L.n.x) % L.n.y; let k = c / nh; var up = 0.0; if (k + 1 < L.n.z) { up = C[2 * n + c + nh]; }
    if (hor(i, j, k, c).y + C[2 * n + c] + up > 0.0) { m += 1.0; if (WHICH == 0) { s += R[c]; } else { s += E[c]; } }
  }
  s /= max(m, 1.0);
  for (var c = 0; c < n; c++) {
    let i = c % L.n.x; let j = (c / L.n.x) % L.n.y; let k = c / nh; var up = 0.0; if (k + 1 < L.n.z) { up = C[2 * n + c + nh]; }
    if (hor(i, j, k, c).y + C[2 * n + c] + up > 0.0) { if (WHICH == 0) { R[c] -= s; } else { E[c] -= s; } }
  }
}
@compute @workgroup_size(256) fn prolong(@builtin(global_invocation_id) g: vec3u) {
  let c = cell(g); if (c >= nn()) { return; } let i = c % L.n.x; let j = (c / L.n.x) % L.n.y; let k = c / (L.n.x * L.n.y);
  E[c] += EC[M[i] + L.nc.x * (M[L.n.x + j] + L.nc.y * M[L.n.x + L.n.y + k])];
}
`;
