// 슈퍼셀 탭의 계산 작업자. core/worker.js와 같은 메시지(init, advance, redraw → grid, frame)를 주고받는다.
// 그래픽카드(WebGPU)가 있으면 방정식을 직접 풀고, 없으면 서버에서 같은 코드로 미리 계산한 기본 실험을 재생한다.
import { Storm, device } from './gpu.js';
import { setup, initial, center, diagnose, DT, DX, DZ } from './physics.js';
import { slices, volume } from './frame.js';
let dev, storm, g, p, run, P, kmax = 0, cfl = 0, play = null, q = Promise.resolve();
const MIN = 5, MAX = 50; // 한 장면에 진행하는 스텝 수 (30초~5분). 장면마다 그래픽카드에서 약 18 MB를 읽는다
// 읽을 장과 층 [장 번호, 첫 층, 끝 층 + 1]: 최하층 θ_m′·q_v, 1~6 km의 u·v (단면과 진단), w 전체, 16 km까지의 q_c·q_r (3차원 그림)
const NEED = [[0, 0, 1], [2, 1, 12], [3, 1, 12], [4, 0, 41], [5, 0, 1], [6, 0, 33], [7, 0, 33]];

const shape = q => q.curved ? 'curved' : 'straight';
const grid = () => ({ type: 'grid', nx: g.nx, nz: g.ny, xc: center(g.nx, g.dx), zc: center(g.ny, g.dy), dt: DT });

/** 필요한 층만 그래픽카드에서 읽어 P(장마다 길이 NF)에 채운다 */
async function readP() {
  const { NH, NF } = storm; let bytes = 0; for (const [, a, b] of NEED) bytes += 4 * NH * (b - a);
  const rd = dev.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = dev.createCommandEncoder(); let off = 0;
  for (const [s, a, b] of NEED) { e.copyBufferToBuffer(storm.b.P, 4 * (NF * s + NH * a), rd, off, 4 * NH * (b - a)); off += 4 * NH * (b - a); }
  dev.queue.submit([e.finish()]); await rd.mapAsync(GPUMapMode.READ); const src = new Float32Array(rd.getMappedRange()); off = 0;
  for (const [s, a, b] of NEED) { P[s].set(src.subarray(off, off + NH * (b - a)), NH * a); off += NH * (b - a); }
  rd.unmap(); rd.destroy();
}

/** 현재 상태 → 화면 한 장면 */
async function frame(msg) {
  await readP(); const d = await storm.diag(true); kmax = Math.max(kmax, d.kdiff);
  let ok = true, wm = 0, um = 0; const { NH } = storm;
  for (const v of P[4]) { if (!Number.isFinite(v)) { ok = false; break; } wm = Math.max(wm, Math.abs(v)); }
  for (const s of [2, 3]) for (let c = NH; c < 12 * NH; c++) um = Math.max(um, Math.abs(P[s][c])); // 수평은 읽은 층(1~6 km)에서
  cfl = Math.max(cfl, wm * DT / DZ, um * DT / DX);
  const f = { ...slices(g, P, d.rain), vol: volume(g, P) }, r = ok ? diagnose(g, P, d.rain, shape(p) === 'straight') : null;
  const diag = r ? { wmax: r.wmax, zmax: r.zmax * 1e3, uhp: Math.max(0, r.scyc), uhm: Math.max(0, -r.santi), rain: r.rain / 1e9 } : {};
  const dead = !ok ? '수치해가 발산하여 적분을 중단했습니다. 이 설정의 결과는 유효하지 않습니다.' : kmax > 1 ? `난류 확산 수가 ${kmax.toFixed(2)}로 안정 한계 1을 넘어 적분을 중단했습니다. 이 설정의 결과는 유효하지 않습니다.` : null;
  postMessage({ type: 'frame', t: storm.t, f, P: new Float32Array(0), diag, health: { ok: ok && kmax <= 1, cfl }, note: `난류 확산 수 최대 ${kmax.toFixed(2)}`, run, ...(dead ? { dead } : {}), ...msg }, Object.values(f).map(a => a.buffer));
}

async function init(d) {
  run = d.run; p = d.params; kmax = 0; cfl = 0;
  if (dev === undefined) { try { dev = await device(self.navigator.gpu); } catch { dev = null; } }
  if (!dev) return replay(d);
  storm?.destroy(); g = setup({ Us: p.Us, shape: shape(p) }); delete g.solver2d; storm = new Storm(dev, g);
  P = Array.from({ length: 8 }, () => new Float32Array(storm.NF)); storm.load(initial(g)); postMessage({ ...grid(), run }); await frame({});
}
async function advance(d) {
  if (play) return play.advance(d);
  const left = Math.round(d.tMax / DT) - storm.n, n = Math.min(left, Math.max(MIN, Math.min(MAX, Math.round(d.dt / DT))));
  const t0 = performance.now(); if (n > 0) storm.step(n); await frame({ wall: performance.now() - t0, adv: n * DT });
}

// 재생: 10분마다 저장한 장면 사이를 선형 보간한다. 단면은 96², 3차원 장은 32³으로 줄여 저장했다
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function replay(d) {
  if (!play) { const j = await (await fetch(new URL('../../data/snap/supercell-replay.json', import.meta.url))).json(); play = { j, t: 0, advance: a => { play.t = Math.min(play.t + a.dt, a.tMax); show({ wall: 0, adv: a.dt }); } }; }
  play.t = 0; const { j } = play, x = Float64Array.from({ length: j.n }, (_, i) => (i - j.n / 2 + 0.5) * j.dx); postMessage({ type: 'grid', run, nx: j.n, nz: j.n, xc: x, zc: x, dt: DT });
  const same = d.params.Us === j.Us && !!d.params.curved === j.curved;
  show({ warn: same ? `이 브라우저에서는 WebGPU를 사용할 수 없어 서버에서 같은 코드로 계산한 결과를 재생합니다. 단면은 ${j.dx / 1000} km 간격, 3차원 그림은 ${j.vn}³ 격자로 줄였습니다.` : `이 브라우저에서는 WebGPU를 사용할 수 없어 서버에서 계산한 기본 실험(직선 호도그래프, U_s = ${j.Us} m/s)을 재생합니다. 다른 설정은 WebGPU를 지원하는 브라우저에서 계산할 수 있습니다.` });
}
function show(msg) {
  const { j } = play, F = j.frames, x = Math.min(play.t / j.every, F.length - 1), i = Math.min(Math.floor(x), F.length - 2), a = x - i, A = F[i], B = F[i + 1], f = {};
  for (const k of Object.keys(A.f)) { const p = bytes(A.f[k].d), q = bytes(B.f[k].d), sa = A.f[k].m / 255, sb = B.f[k].m / 255, sg = A.f[k].s ? 2 : 1, off = A.f[k].s ? 127.5 : 0, o = new Float32Array(p.length);
    for (let m = 0; m < o.length; m++) o[m] = (1 - a) * (p[m] - off) * sa * sg + a * (q[m] - off) * sb * sg; f[k] = o; }
  const D = x >= F.length - 1 ? B.diag : Object.fromEntries(Object.keys(A.diag).map(k => [k, (1 - a) * A.diag[k] + a * B.diag[k]]));
  postMessage({ type: 'frame', t: play.t, f, P: new Float32Array(0), diag: D, health: { ok: true, cfl: j.cfl }, note: `난류 확산 수 최대 ${j.kdiff} (서버 계산)`, run, ...msg }, Object.values(f).map(v => v.buffer));
}

onmessage = ({ data: d }) => { q = q.then(async () => {
  if (d.type === 'init') await init(d);
  else if (d.run !== run || (!storm && !play)) return;
  else if (d.type === 'advance') await advance(d);
  else if (d.type === 'redraw') { if (play) show({ wall: 0, adv: 0, still: true }); else await frame({ wall: 0, adv: 0, still: true }); }
}).catch(e => { postMessage({ type: 'frame', run, t: 0, f: {}, P: new Float32Array(0), diag: {}, health: { ok: false, cfl: 0 }, note: '', dead: `계산 중 오류가 발생했습니다: ${e.message}` }); console.error(e); }); };
