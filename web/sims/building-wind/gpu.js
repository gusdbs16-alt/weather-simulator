// 건물 주위 흐름의 비압축 큰 에디 모의를 그래픽카드(WebGPU, 단정밀도)에서 푸는 솔버. 명세: docs/specs/22-building-wind.md
// ∂u/∂t = −∇·(uu) − ∇π + ∇·τ + f, ∇·u = 0. Arakawa C 격자(텐서곱, 간격 가변), 막힌 셀, RK3 + 단계별 투영,
// 압력은 다중격자(z-선 가우스–자이델, 방향별 조건부 성김)를 전처리로 쓰는 공액기울기법.
// 셀 번호 c = i + NX (j + NY k). u, v, w는 셀의 서쪽·남쪽·아래 면의 값이다. 표(격자, 막힌 셀, 차수, 가중값, 다중격자 단계)는 physics.js setup()이 만든다.
// 이 파일은 화면을 모른다. 브라우저의 navigator.gpu와 Node의 webgpu 패키지가 같은 코드를 쓴다 (tests/building-wind.mjs).

/** X 버퍼(작은 표와 경계면 값)의 자리 */
function layout(s, rm = 1) {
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
  o.size = q; return o;
}

const main = (s, o, rm = 1) => /* wgsl */`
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
      }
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
  return (1.0 - n) * nue(a, 2, p) * (grad(a, 2, p) + grad(2, a, p)) + n * wcoef(ut, 0.5 * dw(2, p), p.z == 0) * ua;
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
// x = emit번째 칸의 면을 내보낸다 (본 영역의 유입면으로 복사된다)
@compute @workgroup_size(64) fn emit(@builtin(global_invocation_id) g: vec3u) {
  let q = i32(g.x); if (q >= NP) { return; } let c = i32(P.emit) + NX * q;
  for (var a = 0; a < 3; a++) { X[OEM + a * NP + q] = U[a * N + c]; }
}
`;

// 다중격자의 한 단계. 평활: 두 색으로 나눈 z-선 가우스–자이델. 축소: 잔차의 합. 보간: 조각 상수
const mgsl = maxz => /* wgsl */`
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

/** 그래픽카드 장치를 연다. 저장 버퍼 한도는 어댑터가 주는 만큼(최대 2 GB) 받는다. 없으면 null */
export async function device(gpu) {
  const ad = await gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return null;
  const req = {}, cap = 2147483644;
  for (const k of ['maxStorageBufferBindingSize', 'maxBufferSize']) req[k] = Math.min(ad.limits[k], cap);
  if (ad.limits.maxStorageBuffersPerShaderStage < 8) return null; req.maxStorageBuffersPerShaderStage = 8;
  return ad.requestDevice({ requiredLimits: req });
}

const STAGES = [0, 1, 2], NS = 11; // NS: 시간 합의 칸 수

/** 작업 묶음 n개를 부른다. 한 방향 한도를 넘으면 둘째 방향으로 접는다 (셰이더의 cell()과 짝) */
const disp = (c, n) => n > 32768 ? c.dispatchWorkgroups(32768, Math.ceil(n / 32768)) : c.dispatchWorkgroups(n);

export class Flow {
  /**
   * dev: GPUDevice. s: physics.js setup()의 결과.
   * opt: { dt, nu (일정한 점성, 해석해 시험), les (false면 ν_t = ν), fx, fy (구동력 m/s²), uc (유출면의 대류 속도 m/s),
   *        gwall (지면의 벽 종류, 주지 않으면 건물과 같음), nit (압력 풀이의 되풀이 횟수), emit (내보낼 면의 x 칸 번호), refine (유입을 주는 선행 영역보다 간격이 몇 분의 1인가. 기본 1),
   *        mix ({ U: 층별 평균 풍속 [m/s], s }: 유입을 U + s × 변동으로 합성, B7),
   *        stats (false면 시간 평균을 쌓을 자리를 잡지 않는다: 브라우저의 순간 계산), sweeps (가장 거친 단계의 평활 횟수), smooth (단계마다 보간 앞뒤의 평활 횟수) }
   */
  constructor(dev, s, opt = {}) {
    const { nx, ny, nz, N } = s, NH = nx * ny, NP = ny * nz, G = GPUBufferUsage, ST = G.STORAGE | G.COPY_SRC | G.COPY_DST;
    if (N % 64) throw new Error('칸 수는 64의 배수여야 한다');
    const rm = opt.refine ?? 1, o = layout(s, rm), need = 4 * 12 * N; if (need > dev.limits.maxStorageBufferBindingSize) throw new Error(`저장 버퍼 한도 ${dev.limits.maxStorageBufferBindingSize} < ${need}`);
    Object.assign(this, { dev, s, o, rm, mix: !!opt.mix, N, NH, NP, n: 0, t: 0, dt: opt.dt ?? 0.1, nit: opt.nit ?? 4, sweeps: opt.sweeps ?? 8, nsm: opt.smooth ?? 2, inflow: !s.perx, nstat: 0 });
    const buf = (floats, use = ST) => dev.createBuffer({ size: 4 * floats, usage: use });
    this.b = { P: buf(12, G.UNIFORM | G.COPY_DST), U: buf(6 * N), F: buf(12 * N), A: buf(7 * N), K: buf(2 * N), R: buf(N), Z: buf(N), X: buf(o.size), S: buf(opt.stats === false ? 4 : NS * N) };
    this.par = { nu: opt.nu ?? 0, fx: opt.fx ?? 0, fy: opt.fy ?? 0, z0g: s.z0g, z0b: s.z0b, uc: opt.uc ?? 0, les: opt.les === false ? 0 : 1, wall: s.wall, gwall: opt.gwall ?? s.wall, emit: opt.emit ?? 0, refc: s.mask.indexOf(1) };
    this.setPar();
    // 표
    const A = new Float32Array(7 * N); A.set(s.l2, N); for (let c = 0; c < N; c++) A[3 * N + c] = s.flags[c];
    for (let a = 0; a < 3; a++) A.set(s.levels[0].c[a], (4 + a) * N);
    dev.queue.writeBuffer(this.b.A, 0, A);
    const X = new Float32Array(o.size); X.set(s.dx, o.DX); X.set(s.dy, o.DY); X.set(s.dz, o.DZ);
    for (let a = 0; a < 3; a++) for (let q = 0; q < 2; q++) X.set(s.wts[a][q], o[`W${a}${q}`]);
    if (opt.mix) { X.set(opt.mix.U, o.MX); X[o.MX + 4 * nz] = opt.mix.s; }
    dev.queue.writeBuffer(this.b.X, 0, X);
    // 주 모듈
    const ent = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }, ...[1, 2, 3, 4, 5, 6, 7, 8].map(b => ({ binding: b, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }))];
    const lay = dev.createBindGroupLayout({ entries: ent }), mod = dev.createShaderModule({ code: main(s, o, rm) }), pl = dev.createPipelineLayout({ bindGroupLayouts: [lay] });
    this.bg = dev.createBindGroup({ layout: lay, entries: ['P', 'U', 'F', 'A', 'K', 'R', 'Z', 'X', 'S'].map((k, i) => ({ binding: i, resource: { buffer: this.b[k] } })) });
    const pipe = (entryPoint, constants = {}) => dev.createComputePipeline({ layout: pl, compute: { module: mod, entryPoint, constants } });
    const st = name => STAGES.map(STG => pipe(name, { STG }));
    const nc = Math.ceil(N / 256), nh = Math.ceil(NH / 64), np = Math.ceil(NP / 64);
    this.p = {}; this.wg = {};
    const add = (name, groups, p) => { this.p[name] = p ?? pipe(name); this.wg[name] = groups; };
    for (const k of ['save', 'strain', 'nut', 'stress', 'flux', 'xr', 'rfix', 'unpin', 'stats']) add(k, nc);
    for (const k of ['pred', 'rhs', 'proj']) add(k, nc, st(k));
    add('outflow', np, st('outflow')); add('qfix', np); add('emit', np); add('refine', np); add('mixmean', Math.ceil(nz / 64)); add('mixapply', np);
    for (const k of ['ap', 'dotrz', 'rsum', 'diag']) add(k, nh);
    for (const k of ['qsum', 'scal1', 'rmean', 'pin', 'diag2']) add(k, 1);
    add('scal2', 1); add('scal2f', 1, pipe('scal2', { FIRST: 1 })); add('pupd', nc); add('pupdf', nc, pipe('pupd', { FIRST: 1 }));
    // 다중격자
    const lv = s.levels, mmod = dev.createShaderModule({ code: mgsl(nz) });
    const ment = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }, ...[1, 2, 3, 4, 5, 6].map(b => ({ binding: b, visibility: GPUShaderStage.COMPUTE, buffer: { type: b === 1 || b === 6 ? 'read-only-storage' : 'storage' } }))];
    const mlay = dev.createBindGroupLayout({ entries: ment }), mpl = dev.createPipelineLayout({ bindGroupLayouts: [mlay] });
    const mp = (entryPoint, constants = {}) => dev.createComputePipeline({ layout: mpl, compute: { module: mmod, entryPoint, constants } });
    this.mp = { red1: mp('relax', { COLOR: 0, FIRST: 1 }), red: mp('relax', { COLOR: 0 }), black: mp('relax', { COLOR: 1 }), restrict: mp('coarsen'), prolong: mp('prolong'), meanR: mp('demean', { WHICH: 0 }), meanE: mp('demean', { WHICH: 1 }) };
    const dummy = buf(4), dE = buf(4), dR = buf(4); this.mb = [dummy, dE, dR];
    this.lev = lv.map((l, q) => {
      const [a, b, c] = l.n, n = a * b * c, nxt = lv[q + 1], Lb = dev.createBuffer({ size: 32, usage: G.UNIFORM | G.COPY_DST });
      dev.queue.writeBuffer(Lb, 0, new Int32Array([a, b, c, s.perx ? 1 : 0, ...(nxt ? nxt.n : [1, 1, 1]), l.shift]));
      let C, E, R;
      if (q === 0) { C = { buffer: this.b.A, offset: 16 * N, size: 12 * N }; E = { buffer: this.b.Z }; R = { buffer: this.b.R }; }
      else { const cb = buf(3 * n), eb = buf(n), rb = buf(n); for (let d = 0; d < 3; d++) dev.queue.writeBuffer(cb, 4 * d * n, l.c[d]); C = { buffer: cb }; E = { buffer: eb }; R = { buffer: rb }; this.mb.push(cb, eb, rb); }
      let M = dummy; if (nxt) { const m = Int32Array.from([...l.par[0], ...l.par[1], ...l.par[2], ...l.st[0], ...l.st[1], ...l.st[2]]); M = dev.createBuffer({ size: 4 * m.length, usage: ST }); dev.queue.writeBuffer(M, 0, m); this.mb.push(M); }
      this.mb.push(Lb);
      return { n, nh: a * b, Lb, C, E, R, M, coarse: nxt ? nxt.n[0] * nxt.n[1] * nxt.n[2] : 0 };
    });
    this.lev.forEach((l, q) => {
      const nx2 = this.lev[q + 1];
      l.bg = dev.createBindGroup({ layout: mlay, entries: [{ binding: 0, resource: { buffer: l.Lb } }, { binding: 1, resource: l.C }, { binding: 2, resource: l.E }, { binding: 3, resource: l.R },
        { binding: 4, resource: nx2 ? nx2.E : { buffer: dE } }, { binding: 5, resource: nx2 ? nx2.R : { buffer: dR } }, { binding: 6, resource: { buffer: l.M } }] });
    });
  }

  setPar(over = {}) {
    Object.assign(this.par, over); const p = this.par, a = new ArrayBuffer(48), f = new Float32Array(a), u = new Uint32Array(a);
    f.set([this.dt, p.nu, p.fx, p.fy, p.z0g, p.z0b, p.uc, p.les]); u.set([p.wall, p.emit, p.refc, p.gwall], 8);
    this.dev.queue.writeBuffer(this.b.P, 0, a);
  }

  /** 초기 속도 (u, v, w: 길이 N의 Float32Array, 셀의 낮은 쪽 면)를 넣는다. 닫힌 면은 0이어야 한다. 유출면은 마지막 칸의 u, 유입면은 첫 칸의 값 */
  load(u, v, w) {
    const { dev, b, N, NP, o, s } = this, U = new Float32Array(6 * N); U.set(u, 0); U.set(v, N); U.set(w, 2 * N); dev.queue.writeBuffer(b.U, 0, U);
    for (const k of ['F', 'K', 'R', 'Z', 'S']) dev.queue.writeBuffer(b[k], 0, new Float32Array(b[k].size / 4));
    dev.queue.writeBuffer(b.A, 8 * N, new Float32Array(N));
    if (this.inflow) {
      const pl = new Float32Array(6 * NP), { nx, ny, nz } = s;
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const q = j + ny * k, c = nx * q; pl[q] = u[c]; pl[NP + q] = v[c]; pl[2 * NP + q] = w[c]; pl[3 * NP + q] = pl[4 * NP + q] = u[c + nx - 1]; }
      dev.queue.writeBuffer(b.X, 4 * o.IN, pl);
    }
    this.n = 0; this.t = 0; this.nstat = 0;
  }
  /** 유입면의 값 (길이 3·NY·NZ: u, v, w)을 넣는다 */
  setInflow(pl) { this.dev.queue.writeBuffer(this.b.X, 4 * this.o.IN, pl); }

  run(c, name, s) { const p = this.p[name]; c.setPipeline(Array.isArray(p) ? p[s] : p); disp(c, this.wg[name]); }
  /** z = M⁻¹ r (다중격자 V 사이클 한 번, 처음 해는 0) */
  vcycle(c) {
    c.setBindGroup(0, this.bg); for (const k of ['rsum', 'rmean', 'rfix']) this.run(c, k);
    const L = this.lev, last = L.length - 1, sm = (l, p) => { c.setPipeline(this.mp[p]); c.dispatchWorkgroups(Math.ceil(l.nh / 64)); };
    for (let q = 0; q < last; q++) { const l = L[q]; c.setBindGroup(0, l.bg); sm(l, 'red1'); sm(l, 'black'); for (let i = 1; i < this.nsm; i++) { sm(l, 'red'); sm(l, 'black'); } c.setPipeline(this.mp.restrict); disp(c, Math.ceil(l.coarse / 64)); }
    { const l = L[last], one = p => { c.setPipeline(this.mp[p]); c.dispatchWorkgroups(1); }; c.setBindGroup(0, l.bg); one('meanR'); sm(l, 'red1'); sm(l, 'black'); for (let i = 0; i < this.sweeps; i++) { sm(l, 'red'); sm(l, 'black'); } for (let i = 0; i < this.sweeps; i++) { sm(l, 'black'); sm(l, 'red'); } one('meanE'); }
    for (let q = last - 1; q >= 0; q--) { const l = L[q]; c.setBindGroup(0, l.bg); c.setPipeline(this.mp.prolong); disp(c, Math.ceil(l.n / 256)); for (let i = 0; i < this.nsm; i++) { sm(l, 'black'); sm(l, 'red'); } }
    c.setBindGroup(0, this.bg);
  }
  /** 잔차 R에서 시작해 φ를 nit번 고친다 */
  solve(c, nit = this.nit) {
    const run = k => this.run(c, k);
    this.vcycle(c); run('dotrz'); run('scal2f'); run('pupdf');
    for (let i = 0; i < nit; i++) { run('ap'); run('scal1'); run('xr'); if (i < nit - 1) { this.vcycle(c); run('dotrz'); run('scal2'); run('pupd'); } }
  }
  /** RK 한 단계를 compute pass에 넣는다 */
  stage(c, s) {
    const run = (k, q) => this.run(c, k, q);
    c.setBindGroup(0, this.bg);
    run('strain'); run('nut'); run('stress'); run('flux');
    if (this.inflow) run('outflow', s);
    run('pred', s);
    if (this.inflow) { run('qsum'); run('qfix'); }
    run('rhs', s); this.solve(c); run('proj', s);
    if (this.par.emitOn) run('emit');
  }
  pass(f) { const e = this.dev.createCommandEncoder(), c = e.beginComputePass(); c.setBindGroup(0, this.bg); f(c); c.end(); this.dev.queue.submit([e.finish()]); }
  /** n 단계 적분 (이 영역만). stat: 단계마다 시간 합에 더한다 */
  step(n = 1, stat = false) {
    for (let i = 0; i < n; i++) this.pass(c => { this.run(c, 'save'); for (const s of STAGES) this.stage(c, s); this.run(c, 'pin'); this.run(c, 'unpin'); if (stat) this.run(c, 'stats'); });
    this.n += n; this.t = this.n * this.dt; if (stat) this.nstat += n;
  }

  /**
   * 압력 풀이의 수렴 (B2b). rhs: 우변 (길이 N, 주지 않으면 지금 상태에서 RK 첫 단계의 예측까지 계산해 얻은 우변).
   * 반환: 되풀이마다의 잔차 2-노름 (처음 값 포함). 풀기 전의 우변은 this.rhs0에 남긴다. 상태를 바꾸므로 시험 끝에만 쓴다
   */
  async convergence(nmax = 15, rhs = null) {
    const run = (c, k, q) => this.run(c, k, q);
    if (rhs) { this.dev.queue.writeBuffer(this.b.R, 0, rhs); this.dev.queue.writeBuffer(this.b.A, 8 * this.N, new Float32Array(this.N)); }
    else this.pass(c => { run(c, 'save'); run(c, 'strain'); run(c, 'nut'); run(c, 'stress'); run(c, 'flux'); if (this.inflow) run(c, 'outflow', 0); run(c, 'pred', 0); if (this.inflow) { run(c, 'qsum'); run(c, 'qfix'); } run(c, 'rhs', 0); });
    this.rhs0 = await this.readBuf('R', 0, this.N);
    const out = [], r2 = async () => Math.sqrt((await this.readBuf('X', 11, 1))[0]);
    this.pass(c => { this.vcycle(c); run(c, 'dotrz'); run(c, 'scal2f'); run(c, 'pupdf'); }); out.push(await r2());
    for (let i = 0; i < nmax; i++) { this.pass(c => { run(c, 'ap'); run(c, 'scal1'); run(c, 'xr'); this.vcycle(c); run(c, 'dotrz'); run(c, 'scal2'); run(c, 'pupd'); }); out.push(await r2()); }
    return out;
  }

  async readBuf(k, off, len) {
    const { dev } = this, rd = dev.createBuffer({ size: 4 * len, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = dev.createCommandEncoder();
    e.copyBufferToBuffer(this.b[k], 4 * off, rd, 0, 4 * len); dev.queue.submit([e.finish()]); await rd.mapAsync(GPUMapMode.READ);
    const a = new Float32Array(rd.getMappedRange().slice(0)); rd.unmap(); rd.destroy(); return a;
  }
  /** 속도 [u, v, w] (각 길이 N) */
  async velocity() { const a = await this.readBuf('U', 0, 3 * this.N); return [0, 1, 2].map(q => a.subarray(q * this.N, (q + 1) * this.N)); }
  async field(k, slot) { return this.readBuf(k, slot * this.N, this.N); }
  /** 쿠랑 수의 합, 확산 수, 발산 × Δt의 최댓값 */
  async diag() { this.pass(c => { this.run(c, 'diag'); this.run(c, 'diag2'); }); const a = await this.readBuf('X', 0, 16); return { cfl: a[8], diff: a[9], div: a[10], qin: a[4], qout: a[5], r2: a[11] }; }
  /** 시간 평균 (stat으로 쌓은 것): { u, v, w (면), spd, uu, vv, ww, uw, vw (셀 중심), tx, ty (u·v 검사체적 아랫면의 아격자·벽 응력) } */
  async mean() {
    const a = await this.readBuf('S', 0, NS * this.N), n = this.nstat || 1, out = {};
    ['u', 'v', 'w', 'spd', 'uu', 'vv', 'ww', 'uw', 'vw', 'tx', 'ty'].forEach((k, q) => { const f = a.subarray(q * this.N, (q + 1) * this.N); for (let c = 0; c < f.length; c++) f[c] /= n; out[k] = f; });
    return out;
  }
  resetStats() { this.dev.queue.writeBuffer(this.b.S, 0, new Float32Array(NS * this.N)); this.nstat = 0; }
  destroy() { for (const b of Object.values(this.b)) b.destroy(); for (const b of this.mb) b.destroy(); }
}

/**
 * 선행 영역과 본 영역을 함께 n 단계 적분한다. RK 단계마다 선행 영역의 한 면을 본 영역의 유입면으로 옮긴다.
 * drv.par.emit이 내보낼 x 칸 번호. stat: 본 영역의 시간 합을 쌓는다
 */
export function advance(drv, mainFlow, n = 1, stat = false) {
  const dev = drv.dev; drv.par.emitOn = true;
  for (let i = 0; i < n; i++) {
    const e = dev.createCommandEncoder(), sub = f => { const c = e.beginComputePass(); f(c); c.end(); };
    sub(c => { c.setBindGroup(0, drv.bg); drv.run(c, 'save'); }); sub(c => { c.setBindGroup(0, mainFlow.bg); mainFlow.run(c, 'save'); });
    for (const s of STAGES) {
      sub(c => drv.stage(c, s));
      if (mainFlow.rm > 1) { e.copyBufferToBuffer(drv.b.X, 4 * drv.o.EM, mainFlow.b.X, 4 * mainFlow.o.IN0, 12 * drv.NP); sub(c => { c.setBindGroup(0, mainFlow.bg); mainFlow.run(c, 'refine'); }); }
      else e.copyBufferToBuffer(drv.b.X, 4 * drv.o.EM, mainFlow.b.X, 4 * mainFlow.o.IN, 12 * mainFlow.NP);
      if (mainFlow.mix) sub(c => { c.setBindGroup(0, mainFlow.bg); mainFlow.run(c, 'mixmean'); mainFlow.run(c, 'mixapply'); });
      sub(c => mainFlow.stage(c, s));
    }
    sub(c => { c.setBindGroup(0, drv.bg); drv.run(c, 'pin'); drv.run(c, 'unpin'); });
    sub(c => { c.setBindGroup(0, mainFlow.bg); mainFlow.run(c, 'pin'); mainFlow.run(c, 'unpin'); if (stat) mainFlow.run(c, 'stats'); });
    dev.queue.submit([e.finish()]);
  }
  for (const f of [drv, mainFlow]) { f.n += n; f.t = f.n * f.dt; } if (stat) mainFlow.nstat += n;
}
