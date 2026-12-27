// 빌딩풍 탭의 작업자. core/worker.js와 같은 메시지(init, advance, redraw → grid, frame)를 주고받는다.
// 처음 장면은 서버에서 화면과 같은 코드로 미리 계산한 시간 평균 바람장이다 (조합마다 하나, web/data/bw/).
// 시작을 누르면 서버에서 미리 계산해 둔 순간 바람을 재생한다 (web/data/bw/play-<조합>.i8z, 같은 코드와 설정). 기록이 없는 조합은 방문자의 그래픽카드(WebGPU)로 선행 영역과 본 영역을 함께 적분해 순간 바람을 보인다. 검증 계산과 같은 코드, 같은 설정이다
import { combo, boxesOf, PLAY } from './model.js';
import { fileOf, unpack, unpackSection, unpackState, playSize, unpackPlay, VIEW } from './frame.js';
import { Flow, device, advance } from './gpu.js';
import * as P from './physics.js';
const NIT = 2, MAXN = 4, K0 = 2; // 압력 풀이의 되풀이 횟수(검증과 같음), 한 장면에 진행하는 최대 단계 수, 평가 고도의 층
let run, cur = null, q = Promise.resolve(), dev, live = null, index = null, play = null, plays = null;
const url = f => new URL(`../../data/bw/${f}`, import.meta.url);
const json = async f => { const r = await fetch(url(f)); if (!r.ok) throw new Error(`${f}을 불러오지 못했습니다`); return r.json(); };
const stop = () => { play?.ctl.abort(); play = null; live?.drv.destroy(); live?.mn.destroy(); live = null; };
const send = (f, msg) => postMessage({ type: 'frame', t: 0, f, P: new Float32Array(0), diag: {}, health: { ok: true, cfl: cur.cfl }, note: cur.note, run, ...msg }, Object.values(f).map(a => a.buffer));
const sect = () => ({ su: cur.s.su.slice(), sw: cur.s.sw.slice(), sW: cur.s.sW.slice() }); // y = 0 연직 단면의 시간 평균 바람 (순간 계산 중에도 평균을 보인다)
const mean = msg => send({ R: cur.g.R.slice(), u: cur.g.u.slice(), v: cur.g.v.slice(), ...sect() }, { tag: '평균 바람', ...msg });

async function init(d) {
  run = d.run; stop(); const c = combo(d.params), j = await json(`${fileOf(c)}.json`), g = unpack(j);
  const bx = boxesOf(d.params), e = unpackSection(j), blocks = bx.filter(b => b.y0 < 0 && b.y1 > 0).map(b => ({ x0: b.x0, x1: b.x1, h: b.h })); // 단면(y = 0)이 지나는 건물
  cur = { c, j, g, cfl: j.cfl, note: `서버에서 ${Math.round(j.avg / 60)}분 동안 평균한 바람장 (시간 간격 ${j.dt} s)`, s: { su: e.u.map(a => a / j.s0), sw: e.w.map(a => a / j.s0), sW: e.w.map(a => a / j.s0) } };
  postMessage({ type: 'grid', run, nx: g.nx, nz: g.ny, xc: g.xc, zc: g.yc, dt: j.dt, boxes: bx, sec: { nx: e.nx, nz: e.nz, xc: e.xc, zc: e.zc, blocks } }); mean({});
}

/** 순간 계산을 준비한다. 할 수 없으면 까닭을 돌려준다 */
async function start() {
  if (dev === undefined) { try { dev = await device(self.navigator.gpu); } catch { dev = null; } }
  if (!dev) return '이 브라우저에서는 WebGPU를 사용할 수 없어 순간 바람을 계산할 수 없습니다. 서버에서 계산한 시간 평균 바람장을 표시합니다.';
  const { c, j } = cur; index ??= await json('index.json'); const meta = index.state?.[c.dir]; if (!meta) return '선행 영역의 저장된 상태가 없어 순간 바람을 계산할 수 없습니다.';
  const g = P.mainGrid(), sd = P.driverSetup(g), sm = P.setup(g, { boxes: P.boxes(c) }), r = await fetch(url(`state-${c.dir}.i16`)); if (!r.ok) return '선행 영역의 저장된 상태를 불러오지 못했습니다.';
  const st = unpackState(await r.arrayBuffer(), meta.m, sd.N), fo = P.force(sd, c.dir), opt = { dt: j.dt, ...fo, nit: NIT, stats: false }; let drv, mn;
  dev.pushErrorScope('out-of-memory'); dev.pushErrorScope('validation');
  try { drv = new Flow(dev, sd, opt); mn = new Flow(dev, sm, { ...opt, uc: P.bulk(st[0], sd) }); } catch (e) { console.error(e); }
  const e1 = await dev.popErrorScope(), e2 = await dev.popErrorScope(), bad = e1 || e2;
  if (bad || !drv || !mn) { drv?.destroy(); mn?.destroy(); return '이 기기의 그래픽 메모리로는 본 영역(192 × 192 × 64칸)을 계산할 수 없습니다. 서버에서 계산한 시간 평균 바람장을 표시합니다.'; }
  drv.load(...st); mn.load(...P.fillMain(sm, sd, st));
  const I = [...sm.xc.keys()].filter(i => sm.xc[i] > VIEW.x[0] && sm.xc[i] < VIEW.x[1]), J = [...sm.yc.keys()].filter(k => sm.yc[k] > VIEW.y[0] && sm.yc[k] < VIEW.y[1]);
  live = { drv, mn, sm, I, J, s0: j.s0, cfl: 0, n: 0 }; return null;
}

/** 평가 고도의 순간 바람 → 화면 한 장면 (셀 중심 값, 화면 영역만) */
async function instant(msg) {
  const { mn, sm, I, J, s0 } = live, { nx, ny, N } = sm, NH = nx * ny, [U, V] = await Promise.all([mn.readBuf('U', NH * K0, NH), mn.readBuf('U', N + NH * K0, NH)]);
  const n = I.length * J.length, R = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n); let ok = true, rmax = 0, o = 0;
  for (const j of J) for (const i of I) { const c = i + nx * j, a = 0.5 * (U[c] + U[c + 1]), b = 0.5 * (V[c] + V[i + nx * ((j + 1) % ny)]), s = Math.hypot(a, b) / s0; if (!Number.isFinite(s)) ok = false; u[o] = a; v[o] = b; R[o++] = s; if (s > rmax) rmax = s; }
  if (live.n++ % 8 === 0) { const d = await mn.diag(); live.cfl = Math.max(live.cfl, d.cfl, d.diff); }
  const dead = !ok ? '수치해가 발산하여 적분을 중단했습니다. 이 설정의 결과는 유효하지 않습니다.' : live.cfl > 1 ? `쿠랑 수 또는 확산 수가 ${live.cfl.toFixed(2)}로 안정 한계 1을 넘어 적분을 중단했습니다.` : null;
  send({ R, u, v, ...sect() }, { tag: '순간 바람', t: mn.t, diag: { rmax }, health: { ok: ok && live.cfl <= 1, cfl: live.cfl }, note: `이 기기에서 계산한 순간 바람 (시간 간격 ${mn.dt} s)`, ...(dead ? { dead } : {}), ...msg });
}

/** 순간 바람의 기록을 받기 시작한다. 앞에서부터 풀어 frames에 쌓으므로 다 받기 전에 재생할 수 있다 */
async function openPlay() {
  const name = fileOf(cur.c); if (!PLAY[name] || typeof DecompressionStream === 'undefined') return false;
  plays ??= await json('play.json'); const h = plays[name], ctl = new AbortController(), r = await fetch(url(`play-${name}.i8z`), { signal: ctl.signal }); if (!r.ok) throw new Error('순간 바람의 기록을 불러오지 못했습니다');
  const p = { h, ctl, frames: [], t: 0, end: false, err: null, wake: null }, n = playSize(h), un = unpackPlay(h), rd = r.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  (async () => {
    let buf = new Uint8Array(n), o = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; for (let q = 0; q < value.length;) { const k = Math.min(n - o, value.length - q); buf.set(value.subarray(q, q + k), o); o += k; q += k; if (o === n) { p.frames.push(un.next(buf)); o = 0; p.wake?.(); } } }
    if (p.frames.length !== h.nf) throw new Error(`순간 바람의 기록이 ${p.frames.length}장면에서 끊겼습니다`);
  })().catch(e => { p.err = e; }).finally(() => { p.end = true; p.wake?.(); });
  play = p; return true;
}
/** 시각 play.t의 바람: 앞뒤 두 장면 사이를 시간에 대하여 직선으로 잇는다 */
async function played(msg) {
  const { h, frames } = play, last = h.nf - 1, a = Math.min(Math.floor(play.t / h.every + 1e-9), last), b = Math.min(a + 1, last), w = Math.min(Math.max(play.t / h.every - a, 0), 1), p = play;
  while (frames.length <= b && !p.end) await new Promise(ok => { p.wake = ok; });
  if (p.err || frames.length <= b) throw p.err ?? new Error('순간 바람의 기록이 모자랍니다');
  const A = frames[a], B = frames[b], s0 = cur.j.s0, np = h.nx * h.ny, ns = h.nx * h.nz, mix = (o, n, k = 1) => { const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = k * ((1 - w) * A[o + i] + w * B[o + i]); return r; };
  const u = mix(0, np), v = mix(np, np), su = mix(2 * np, ns, 1 / s0), sw = mix(2 * np + ns, ns, 1 / s0), R = new Float32Array(np); let rmax = 0; for (let i = 0; i < np; i++) { R[i] = Math.hypot(u[i], v[i]) / s0; if (R[i] > rmax) rmax = R[i]; }
  send({ R, u, v, su, sw, sW: sw.slice() }, { tag: '순간 바람', t: play.t, diag: { rmax }, health: { ok: true, cfl: h.cfl }, note: '서버에서 계산한 순간 바람의 재생', ...msg });
}

async function step(d) {
  if (!live && (play || await openPlay())) {
    const end = Math.min(d.tMax, (play.h.nf - 1) * play.h.every), adv = Math.min(d.dt, 1, end - play.t), t0 = performance.now(); play.t = Math.min(play.t + adv, end);
    return played({ wall: performance.now() - t0, adv, ...(play.t >= end - 1e-6 ? { dead: `서버에서 계산해 둔 순간 바람 ${Math.round(end)}초를 모두 재생했습니다.` } : {}) });
  }
  if (!live) { const why = await start(); if (why) return mean({ dead: why, still: true }); }
  const { drv, mn } = live, left = Math.round(d.tMax / mn.dt) - mn.n, n = Math.min(left, Math.max(1, Math.min(MAXN, Math.round(d.dt / mn.dt)))), t0 = performance.now();
  if (n > 0) advance(drv, mn, n); await instant({ wall: performance.now() - t0, adv: n * mn.dt });
}

onmessage = ({ data: d }) => { q = q.then(async () => {
  if (d.type === 'init') await init(d);
  else if (d.run !== run || !cur) return;
  else if (d.type === 'advance') await step(d);
  else if (play) await played({ still: true });
  else if (live) await instant({ still: true });
  else mean({ still: true });
}).catch(e => { postMessage({ type: 'frame', run, t: 0, f: {}, P: new Float32Array(0), diag: {}, health: { ok: false, cfl: 0 }, note: '', dead: `계산 결과를 표시하지 못했습니다: ${e.message}` }); console.error(e); }); };
