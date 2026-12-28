// 건물 주위 흐름의 비압축 큰 에디 모의를 그래픽카드(WebGPU, 단정밀도)에서 푸는 솔버. 명세: docs/specs/22-building-wind.md
// ∂u/∂t = −∇·(uu) − ∇π + ∇·τ + f, ∇·u = 0. Arakawa C 격자(텐서곱, 간격 가변), 막힌 셀, RK3 + 단계별 투영,
// 압력은 다중격자(z-선 가우스–자이델, 방향별 조건부 성김)를 전처리로 쓰는 공액기울기법.
// 셀 번호 c = i + NX (j + NY k). u, v, w는 셀의 서쪽·남쪽·아래 면의 값이다. 표(격자, 막힌 셀, 차수, 가중값, 다중격자 단계)는 physics.js setup()이 만든다.
// 이 파일은 화면을 모른다. 브라우저의 navigator.gpu와 Node의 webgpu 패키지가 같은 코드를 쓴다 (tests/building-wind.mjs). 셰이더 코드는 shader.js에 있다.
import { layout, main, mgsl } from './shader.js';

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
    if (s.nw) { X.set(s.nw.lay, o.NL); X.set(s.nw.hu, o.NH); X.set(s.nw.hv, o.NH + nx); X.set(s.nw.gu, o.NG); X.set(s.nw.gv, o.NG + NH); }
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
    add('outflow', np, st('outflow')); add('qfix', np); add('emit', np); add('emitvw', np); add('refine', np); add('mixmean', Math.ceil(nz / 64)); add('mixapply', np);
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
    if (this.par.emitOn) run('emitvw');
    run('strain'); run('nut'); run('stress'); run('flux');
    if (this.inflow) run('outflow', s);
    run('pred', s);
    if (this.inflow) { run('qsum'); run('qfix'); }
    run('rhs', s); this.solve(c); run('proj', s);
    if (this.par.emitOn) run('emit');
  }
  /** 지금 상태에서 내보낼 면의 u, v, w (각 NY·NZ개)를 읽는다 */
  async face() { this.pass(c => { this.run(c, 'emit'); this.run(c, 'emitvw'); }); return this.readBuf('X', this.o.EM, 3 * this.NP); }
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
