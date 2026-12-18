// 한 변이 2π인 주기 상자의 비압축성 나비에–스토크스 방정식을 그래픽카드(WebGPU, 단정밀도)에서 푸는 유사 스펙트럼 솔버.
// 명세: docs/specs/08-turbulence.md. 무차원 식 ∂u/∂t = u×ω − ∇P + ν∇²u, ∇·u = 0, ν = 1/Re.
// 스펙트럼 계수 û는 u(x) = Σ û_k exp(ik·x)가 되도록 1/N³로 나눈 값이다. 비선형항 u×ω는 물리 공간에서 곱하고,
// 파수 공간에서 비발산 성분만 남긴 뒤 |k| > K를 지운다 (K ≤ N/3이면 2차 곱의 겹침 오차가 생기지 않는다).
// 시간 적분은 점성항을 적분인자 exp(−νk²t)로 정확히 푸는 RK4다.
// 이 파일은 화면을 모른다. 브라우저의 navigator.gpu와 Node의 webgpu 패키지가 같은 코드를 쓴다 (tests/turbulence.mjs).

const wgsl = (N, K) => {
  const M = N ** 3, LOG = Math.log2(N);
  return /* wgsl */`
const N = ${N}u; const M = ${M}u; const H = ${N / 2}u; const LOG = ${LOG}u; const KK = ${K * K}.0; const NN = ${N * N}u;
struct Par { dt: f32, nu: f32, inv: f32, zs: u32 }
@group(0) @binding(0) var<uniform> P: Par;
@group(0) @binding(1) var<storage, read_write> U: array<vec2f>;  // 현재 상태 û (성분 3개)
@group(0) @binding(2) var<storage, read_write> S: array<vec2f>;  // RK4 중간 단계의 상태
@group(0) @binding(3) var<storage, read_write> A: array<vec2f>;  // RK4 기울기의 누적
@group(0) @binding(4) var<storage, read_write> W: array<vec2f>;  // FFT 작업 공간
@group(0) @binding(5) var<storage, read_write> X: array<f32>;    // 화면 출력과 부분합
@group(0) @binding(6) var<storage, read> TW: array<vec2f>;       // exp(−2πim/N), m < N/2
@group(0) @binding(7) var<storage, read_write> D: array<f32>;    // 진단: [0, 512) 부분합, 512 개수, 513 최대 풍속, 520~ 스펙트럼, 600~ (E, Z)
fn wn(i: u32) -> f32 { return select(f32(i), f32(i) - f32(N), i >= H); }
fn kv(c: u32) -> vec3f { return vec3f(wn(c % N), wn((c / N) % N), wn(c / NN)); }
fn ng(c: u32) -> u32 { let i = c % N; let j = (c / N) % N; let k = c / NN; return ((N - i) % N) + N * (((N - j) % N) + N * ((N - k) % N)); }
fn cj(a: vec2f) -> vec2f { return vec2f(a.x, -a.y); }
fn cm(a: vec2f, b: vec2f) -> vec2f { return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
var<workgroup> red: array<vec2f, 256>;
var<workgroup> sh: array<vec2f, N>;

// û (또는 단계 상태) → W = û + iω̂ = û − k×û. 역변환하면 실수부가 u, 허수부가 ω
override SRC: u32 = 0u;
@compute @workgroup_size(256) fn pack(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x; if (c >= M) { return; }
  var s0 = U[c]; var s1 = U[M + c]; var s2 = U[2u * M + c];
  if (SRC == 1u) { s0 = S[c]; s1 = S[M + c]; s2 = S[2u * M + c]; }
  let k = kv(c);
  W[c] = s0 - (k.y * s2 - k.z * s1); W[M + c] = s1 - (k.z * s0 - k.x * s2); W[2u * M + c] = s2 - (k.x * s1 - k.y * s0);
}

// 물리 공간의 u×ω. 두 실수장을 복소수 하나에 담는다: W0 = n_x + i n_y, W1 = n_z
@compute @workgroup_size(256) fn nonlin(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x; if (c >= M) { return; }
  let a = W[c]; let b = W[M + c]; let d = W[2u * M + c];
  let n = cross(vec3f(a.x, b.x, d.x), vec3f(a.y, b.y, d.y));
  W[c] = vec2f(n.x, n.y); W[M + c] = vec2f(n.z, 0.0);
}

// 한 방향 길이 N의 FFT. 작업 그룹 하나가 선 하나를 맡는다. 정방향 exp(−i), 역방향 exp(+i), 어느 쪽도 나누지 않는다
override AX: u32 = 0u; override INV: bool = false;
@compute @workgroup_size(H) fn fft(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let a = wg.x % N; let b = wg.x / N; var base = N * wg.x; var st = 1u;
  if (AX == 1u) { base = a + NN * b; st = N; } else if (AX == 2u) { base = a + N * b; st = NN; }
  base += wg.y * M; let t = l.x;
  sh[reverseBits(t) >> (32u - LOG)] = W[base + t * st]; sh[reverseBits(t + H) >> (32u - LOG)] = W[base + (t + H) * st];
  workgroupBarrier();
  for (var s = 0u; s < LOG; s++) {
    let h = 1u << s; let i0 = ((t >> s) << (s + 1u)) + (t & (h - 1u)); let i1 = i0 + h;
    var w = TW[(t & (h - 1u)) << (LOG - 1u - s)]; if (INV) { w.y = -w.y; }
    let x = sh[i0]; let y = cm(sh[i1], w); workgroupBarrier();
    sh[i0] = x + y; sh[i1] = x - y; workgroupBarrier();
  }
  W[base + t * st] = sh[t]; W[base + (t + H) * st] = sh[t + H];
}

// 변환한 비선형항을 두 실수장으로 나누고, 비발산 성분만 남기고, |k| > K를 지운 뒤 RK4 단계 STG를 진행한다
// E = exp(−νk²Δt), E½ = exp(−νk²Δt/2). a = N(ûₙ), b = N(E½(ûₙ + Δt a/2)), c = N(E½ûₙ + Δt b/2), d = N(Eûₙ + Δt E½ c)
// ûₙ₊₁ = Eûₙ + Δt (E a + 2E½ b + 2E½ c + d)/6
override STG: u32 = 0u;
@compute @workgroup_size(256) fn unpack(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x; if (c >= M) { return; }
  let k = kv(c); let kk = dot(k, k); var r = array<vec2f, 3>(vec2f(0.0), vec2f(0.0), vec2f(0.0));
  if (kk > 0.0 && kk <= KK) {
    let n = ng(c); let f = W[c]; let fb = cj(W[n]); let h = 0.5 * P.inv; let d = (f - fb) * h;
    r[0] = (f + fb) * h; r[1] = vec2f(d.y, -d.x); r[2] = (W[M + c] + cj(W[M + n])) * h;
    let q = (k.x * r[0] + k.y * r[1] + k.z * r[2]) / kk; r[0] -= k.x * q; r[1] -= k.y * q; r[2] -= k.z * q;
  }
  let E = exp(-P.nu * kk * P.dt); let Eh = exp(-0.5 * P.nu * kk * P.dt); let dt = P.dt;
  for (var j = 0u; j < 3u; j++) {
    let o = j * M + c; let u = U[o]; let v = r[j];
    if (STG == 0u) { A[o] = E * v; S[o] = Eh * (u + 0.5 * dt * v); }
    else if (STG == 1u) { A[o] += 2.0 * Eh * v; S[o] = Eh * u + 0.5 * dt * v; }
    else if (STG == 2u) { A[o] += 2.0 * Eh * v; S[o] = E * u + dt * Eh * v; }
    else { U[o] = E * u + dt / 6.0 * (A[o] + v); }
  }
}

// 물리 공간의 초기장(W에 실수로 넣고 정방향 변환한 것) → û. 비발산 성분만 남기고 |k| > K와 평균류를 지운다
@compute @workgroup_size(256) fn setup(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x; if (c >= M) { return; }
  let k = kv(c); let kk = dot(k, k); var r = array<vec2f, 3>(vec2f(0.0), vec2f(0.0), vec2f(0.0));
  if (kk > 0.0 && kk <= KK) {
    let n = ng(c); for (var j = 0u; j < 3u; j++) { r[j] = (W[j * M + c] + cj(W[j * M + n])) * (0.5 * P.inv); }
    let q = (k.x * r[0] + k.y * r[1] + k.z * r[2]) / kk; r[0] -= k.x * q; r[1] -= k.y * q; r[2] -= k.z * q;
  }
  for (var j = 0u; j < 3u; j++) { U[j * M + c] = r[j]; }
}

// 상자 평균 운동에너지 E = Σ|û|²/2와 엔스트로피 Z = Σ|k×û|²/2. 작업 그룹 256개의 부분합 → 하나로 모아 D에 차례로 쌓는다
@compute @workgroup_size(256) fn energy(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) w: vec3u) {
  var e = 0.0; var z = 0.0;
  for (var c = g.x; c < M; c += 65536u) {
    let k = kv(c); let a = U[c]; let b = U[M + c]; let d = U[2u * M + c];
    let x0 = k.y * d - k.z * b; let x1 = k.z * a - k.x * d; let x2 = k.x * b - k.y * a;
    e += dot(a, a) + dot(b, b) + dot(d, d); z += dot(x0, x0) + dot(x1, x1) + dot(x2, x2);
  }
  red[l.x] = vec2f(e, z); workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (l.x < s) { red[l.x] += red[l.x + s]; } workgroupBarrier(); }
  if (l.x == 0u) { D[2u * w.x] = red[0].x; D[2u * w.x + 1u] = red[0].y; }
}
@compute @workgroup_size(256) fn energy2(@builtin(local_invocation_id) l: vec3u) {
  red[l.x] = vec2f(D[2u * l.x], D[2u * l.x + 1u]); workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (l.x < s) { red[l.x] += red[l.x + s]; } workgroupBarrier(); }
  if (l.x == 0u) { let n = u32(D[512]); D[600u + 2u * n] = 0.5 * red[0].x; D[601u + 2u * n] = 0.5 * red[0].y; D[512] = f32(n + 1u); }
}

// 화면 출력 (W = u + iω인 물리 공간): X[0, M) 와도 크기, X[M, M + 6N²) 높이 zs의 u, v, w, ωx, ωy, ωz, 그다음 최대 풍속의 부분값
@compute @workgroup_size(256) fn output(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) w: vec3u) {
  let c = g.x; let a = W[c]; let b = W[M + c]; let d = W[2u * M + c];
  X[c] = sqrt(a.y * a.y + b.y * b.y + d.y * d.y);
  if (c / NN == P.zs) { let q = M + c % NN; X[q] = a.x; X[q + NN] = b.x; X[q + 2u * NN] = d.x; X[q + 3u * NN] = a.y; X[q + 4u * NN] = b.y; X[q + 5u * NN] = d.y; }
  red[l.x] = vec2f(sqrt(a.x * a.x + b.x * b.x + d.x * d.x), 0.0); workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (l.x < s) { red[l.x].x = max(red[l.x].x, red[l.x + s].x); } workgroupBarrier(); }
  if (l.x == 0u) { X[M + 6u * NN + w.x] = red[0].x; }
}
@compute @workgroup_size(256) fn umax(@builtin(local_invocation_id) l: vec3u) {
  var m = 0.0; for (var i = l.x; i < M / 256u; i += 256u) { m = max(m, X[M + 6u * NN + i]); }
  red[l.x] = vec2f(m, 0.0); workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (l.x < s) { red[l.x].x = max(red[l.x].x, red[l.x + s].x); } workgroupBarrier(); }
  if (l.x == 0u) { D[513] = red[0].x; }
}

// 에너지 스펙트럼 E(k) = Σ_{k−½ ≤ |k| < k+½} |û|²/2. 선 하나씩 부분합을 만든 뒤 껍질마다 모은다
@compute @workgroup_size(64) fn spec(@builtin(global_invocation_id) g: vec3u) {
  let row = g.x; if (row >= NN) { return; } var s: array<f32, 24>;
  for (var i = 0u; i < N; i++) { let c = i + N * row; let k = kv(c); let b = u32(round(sqrt(dot(k, k))));
    if (b < 24u) { let p = U[c]; let q = U[M + c]; let r = U[2u * M + c]; s[b] += 0.5 * (dot(p, p) + dot(q, q) + dot(r, r)); } }
  let o = M + 6u * NN + M / 256u + 24u * row; for (var b = 0u; b < 24u; b++) { X[o + b] = s[b]; }
}
@compute @workgroup_size(32) fn spec2(@builtin(local_invocation_id) l: vec3u) {
  if (l.x >= 24u) { return; } var e = 0.0; let o = M + 6u * NN + M / 256u;
  for (var r = 0u; r < NN; r++) { e += X[o + 24u * r + l.x]; } D[520u + l.x] = e;
}
`;
};

/** 그래픽카드 장치를 연다. 없으면 null */
export async function device(gpu) {
  const ad = await gpu?.requestAdapter(); if (!ad) return null;
  return ad.requestDevice();
}

export class Box {
  /** dev: GPUDevice. N: 격자 수(2의 거듭제곱), K: 절단 파수, dt: 무차원 시간 간격 */
  constructor(dev, { N = 64, K = 21, Re = 200, dt = 0.02, zs = N / 4 } = {}) {
    const M = N ** 3, U = GPUBufferUsage, S = U.STORAGE | U.COPY_SRC | U.COPY_DST; Object.assign(this, { dev, N, K, M, Re, dt, zs, t: 0, n: 0 });
    this.CAP = 2048; this.nx = M + 6 * N * N; // 한 번에 쌓을 수 있는 단계 수, 화면 출력의 길이
    const buf = (bytes, use = S) => dev.createBuffer({ size: bytes, usage: use });
    this.b = { P: buf(16, U.UNIFORM | U.COPY_DST), U: buf(24 * M), S: buf(24 * M), A: buf(24 * M), W: buf(24 * M), X: buf(4 * (this.nx + M / 256 + 24 * N * N)), TW: buf(4 * N), D: buf(4 * (600 + 2 * this.CAP)) };
    const tw = new Float32Array(N); for (let m = 0; m < N / 2; m++) { tw[2 * m] = Math.cos(2 * Math.PI * m / N); tw[2 * m + 1] = -Math.sin(2 * Math.PI * m / N); } dev.queue.writeBuffer(this.b.TW, 0, tw);
    const st = { type: 'storage' }, ent = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }, ...[1, 2, 3, 4, 5].map(b => ({ binding: b, visibility: GPUShaderStage.COMPUTE, buffer: st })), { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }, { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: st }];
    const lay = dev.createBindGroupLayout({ entries: ent }), mod = dev.createShaderModule({ code: wgsl(N, K) }), pl = dev.createPipelineLayout({ bindGroupLayouts: [lay] });
    this.bg = dev.createBindGroup({ layout: lay, entries: ['P', 'U', 'S', 'A', 'W', 'X', 'TW', 'D'].map((k, i) => ({ binding: i, resource: { buffer: this.b[k] } })) });
    const pipe = (entryPoint, constants = {}) => dev.createComputePipeline({ layout: pl, compute: { module: mod, entryPoint, constants } });
    this.p = { pack: [0, 1].map(SRC => pipe('pack', { SRC })), nonlin: pipe('nonlin'), unpack: [0, 1, 2, 3].map(STG => pipe('unpack', { STG })), init: pipe('setup'), energy: pipe('energy'), energy2: pipe('energy2'), output: pipe('output'), umax: pipe('umax'), spec: pipe('spec'), spec2: pipe('spec2'),
      fft: [0, 1].map(inv => [0, 1, 2].map(AX => pipe('fft', { AX, INV: inv }))) };
    this.rd = { X: buf(4 * this.nx, U.MAP_READ | U.COPY_DST), D: buf(4 * (600 + 2 * this.CAP), U.MAP_READ | U.COPY_DST), W: buf(24 * M, U.MAP_READ | U.COPY_DST) };
    this.params();
  }
  params() { this.dev.queue.writeBuffer(this.b.P, 0, new Uint32Array([...new Uint32Array(new Float32Array([this.dt, 1 / this.Re, 1 / this.M]).buffer), this.zs])); }
  setRe(Re) { this.Re = Re; this.params(); }
  /** 계산 단계 목록을 한 compute pass에 넣는다 */
  pass(enc, f) { const c = enc.beginComputePass(); c.setBindGroup(0, this.bg); const run = (p, x, y = 1) => { c.setPipeline(p); c.dispatchWorkgroups(x, y); }; f(run); c.end(); }
  fft3(run, inv, comps) { const { N } = this; for (const ax of [0, 1, 2]) run(this.p.fft[inv ? 1 : 0][ax], N * N, comps); }
  /** 물리 공간의 초기 속도 u (길이 3M, x가 가장 빨리 변함) → û. 시간과 진단을 처음으로 돌린다 */
  load(u) {
    const { M, dev } = this, w = new Float32Array(6 * M); for (let i = 0; i < 3 * M; i++) w[2 * i] = u[i];
    dev.queue.writeBuffer(this.b.W, 0, w); dev.queue.writeBuffer(this.b.D, 512 * 4, new Float32Array([0])); this.t = 0; this.n = 0;
    const e = dev.createCommandEncoder(); this.pass(e, run => { this.fft3(run, false, 3); run(this.p.init, M / 256); this.diag(run); }); dev.queue.submit([e.finish()]);
  }
  diag(run) { run(this.p.energy, 256); run(this.p.energy2, 1); }
  rhs(run, src, stg) { const { M } = this; run(this.p.pack[src], M / 256); this.fft3(run, true, 3); run(this.p.nonlin, M / 256); this.fft3(run, false, 2); run(this.p.unpack[stg], M / 256); }
  /** n단계 적분. 단계마다 E와 Z를 쌓는다 (read()로 꺼낼 때까지 CAP개까지) */
  step(n = 1) {
    const e = this.dev.createCommandEncoder();
    this.pass(e, run => { for (let i = 0; i < n; i++) { this.rhs(run, 0, 0); this.rhs(run, 1, 1); this.rhs(run, 1, 2); this.rhs(run, 1, 3); this.diag(run); } });
    this.dev.queue.submit([e.finish()]); this.n += n; this.t = this.n * this.dt;
  }
  async map(b, bytes) { await b.mapAsync(GPUMapMode.READ, 0, bytes); const o = new Float32Array(b.getMappedRange(0, bytes).slice(0)); b.unmap(); return o; }
  /** 쌓인 진단 [{E, Z}], 최대 풍속, 스펙트럼, (view면) 와도 크기와 수평 단면. 진단 목록은 비운다 */
  async read(view = true) {
    const { M, N, dev } = this, e = dev.createCommandEncoder();
    this.pass(e, run => { if (view) { run(this.p.pack[0], M / 256); this.fft3(run, true, 3); run(this.p.output, M / 256); run(this.p.umax, 1); } run(this.p.spec, N * N / 64); run(this.p.spec2, 1); });
    e.copyBufferToBuffer(this.b.D, 0, this.rd.D, 0, this.rd.D.size); if (view) e.copyBufferToBuffer(this.b.X, 0, this.rd.X, 0, 4 * this.nx);
    dev.queue.submit([e.finish()]); dev.queue.writeBuffer(this.b.D, 512 * 4, new Float32Array([0]));
    const D = await this.map(this.rd.D, this.rd.D.size), X = view ? await this.map(this.rd.X, 4 * this.nx) : null, n = D[512];
    if (n > this.CAP) throw new Error('진단 저장 공간을 넘었습니다. read()를 더 자주 불러야 합니다.');
    const series = Array.from({ length: n }, (_, i) => ({ E: D[600 + 2 * i], Z: D[601 + 2 * i] }));
    return { series, umax: view ? D[513] : NaN, spec: D.slice(520, 520 + this.K + 1), vol: X?.subarray(0, M), slice: X?.subarray(M, M + 6 * N * N) };
  }
  /** 물리 공간의 u와 ω (시험용): 길이 6M, 성분 j의 점 c가 [2(jM + c)] = u_j, [2(jM + c) + 1] = ω_j */
  async physical() {
    const { M, dev } = this, e = dev.createCommandEncoder(); this.pass(e, run => { run(this.p.pack[0], M / 256); this.fft3(run, true, 3); });
    e.copyBufferToBuffer(this.b.W, 0, this.rd.W, 0, 24 * M); dev.queue.submit([e.finish()]); return this.map(this.rd.W, 24 * M);
  }
  /** 스펙트럼 계수 û (시험용): 길이 6M, 성분 j의 모드 c가 [2(jM + c)], [2(jM + c) + 1] = 실수부, 허수부 */
  async spectral() { const { M, dev } = this, e = dev.createCommandEncoder(); e.copyBufferToBuffer(this.b.U, 0, this.rd.W, 0, 24 * M); dev.queue.submit([e.finish()]); return this.map(this.rd.W, 24 * M); }
  destroy() { for (const b of [...Object.values(this.b), ...Object.values(this.rd)]) b.destroy(); }
}
