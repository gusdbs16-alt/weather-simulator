// 빌딩풍 탭이 보여 줄 시간 평균 바람장을 조합마다 계산한다 (scripts/snapshots.mjs가 부른다) → web/data/bw/<조합>.json
// 계산은 검증 표와 같은 실행기(verify/building-wind_run.mjs: 화면과 같은 WGSL 코드를 Node의 WebGPU로 실행)를 쓰고, 조합마다 결과를 tmp/verify-cache/에 둔다.
// 조합 하나는 서버 GPU에서 약 52분이다 (추정. 선행 영역의 평형 상태에서 시작해 300 s 뒤 2,400 s 평균, Δt 0.05 s)
import fs from 'node:fs';
import { OPEN, combo } from '../web/sims/building-wind/model.js';
import { pack, packSection, packState, fileOf, mirrorMean, symmetric, VIEW } from '../web/sims/building-wind/frame.js';
import { H_LIST, W_LIST, S_LIST, ZE, boxes } from '../web/sims/building-wind/physics.js';
import { adapter, spin, main, s0of, keep, canon, DT_MAP } from '../verify/building-wind_jobs.mjs';
const r = x => +x.toPrecision(5);
const pack16 = a => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); m = +m.toPrecision(6) * (1 + 1e-5) || 1; return { m, b: 16, d: Buffer.from(Int16Array.from(a, v => Math.round(v / m * 32767)).buffer).toString('base64') }; };
/** 평균장에 좌우 대칭 평균을 쓰는 조합: 풍향 0°이고 배치가 y에 대칭일 때만 (명세 22b) */
export const useMirror = c => c.dir === 0 && symmetric(boxes(c));
/** 공개한 배치(OPEN)에서 조절값이 만들 수 있는 모든 조합 (중복 없이) */
export function combos() {
  const out = new Map();
  for (let layout = 0; layout < OPEN; layout++) for (const H of H_LIST) for (let W = 0; W < W_LIST.length; W++) for (let S = 0; S < S_LIST.length; S++) for (const oblique of [false, true]) { const c = combo({ layout, H, W, S, oblique }); out.set(fileOf(c), c); }
  return out;
}

export async function snapshot(m, w) {
  await adapter();
  const sp = { 0: await spin(0), 45: await spin(45) }, S0 = {}, list = combos(), files = {};
  // 모든 계산의 Δt는 DT_MAP으로 같아야 한다. 쿠랑 수로 멈춰 Δt가 줄면 유입 난류의 표본이 달라져 조합끼리 견줄 수 없으므로 싣지 않고 멈춘다
  const run = async (dir, p) => { const q = await main(sp[dir], { p, dir, dt0: DT_MAP }); if (Math.abs(q.dt / DT_MAP - 1) > 1e-6) throw new Error(`building-wind: ${JSON.stringify(p)}, ${dir}°의 Δt가 ${q.dt} s로 줄어 다른 조합과 견줄 수 없습니다`); return q; };
  // 건물이 없는 계산: 풍속비의 분모 S₀
  for (const dir of [0, 45]) S0[dir] = s0of(await run(dir, null));
  // 브라우저의 순간 계산이 시작할 선행 영역 상태 (16비트로 줄임, 약 4.7 MB). JSON이 아니므로 여기서 바로 쓴다
  const state = {}; fs.mkdirSync('web/data/bw', { recursive: true });
  for (const dir of [0, 45]) { const b = fs.readFileSync(sp[dir].state), a = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), N = a.length / 3, st = packState([0, 1, 2].map(q => a.subarray(q * N, (q + 1) * N))); fs.writeFileSync(`web/data/bw/state-${dir}.i16`, Buffer.from(st.data.buffer)); state[dir] = { m: st.m }; }
  const jobs = [...list].map(([name, c]) => [name, c, keep(run(c.dir, canon(c)))]);
  const p0 = combo({ ...Object.fromEntries(m.params.map(q => [q.key, q.def])), ...w.set }), home = fileOf(p0); let fig = null;
  for (const [name, c, job] of jobs) {
    const q = await job, { nx, nz, xc, zc } = q, s0 = S0[c.dir], sym = useMirror(c), pl = sym ? mirrorMean(q.plane) : q.plane;
    // y = 0 단면: 면의 값을 셀 중심으로
    const u = new Float32Array(nx * nz), ww = new Float32Array(nx * nz);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = i + nx * k; u[a] = 0.5 * (q.section.u[a] + q.section.u[i < nx - 1 ? a + 1 : a]); ww[a] = 0.5 * (q.section.w[a] + (k < nz - 1 ? q.section.w[a + nx] : 0)); }
    const f = pack(pl, pl.x, pl.y, s0, { cfl: +q.worst.cfl.toFixed(2), dt: q.dt, avg: Math.round(q.t - 300), ze: ZE, ...(sym ? { sym: true } : {}) });
    f.sec = packSection(u, ww, xc, zc, s0); files[`web/data/bw/${name}.json`] = f;
    if (name === home) { // 첫 화면 그림: 풍속비와 평균 바람 (탭의 그림과 같은 범위, 같은 그리기)
      const I = [...pl.x.keys()].filter(i => pl.x[i] > VIEW.x[0] && pl.x[i] < VIEW.x[1]), J = [...pl.y.keys()].filter(j => pl.y[j] > VIEW.y[0] && pl.y[j] < VIEW.y[1]), n0 = pl.x.length;
      const cut = a => J.flatMap(j => I.map(i => a[i + n0 * j]));
      fig = { grid: { nx: I.length, nz: J.length, xc: I.map(i => r(pl.x[i])), zc: J.map(j => r(pl.y[j])), boxes: boxes(c) }, R: cut(pl.spd).map(v => v / s0), u: cut(pl.u), v: cut(pl.v) };
    }
  }
  if (!fig) throw new Error(`building-wind: 첫 화면의 조합 ${home}이 없습니다`);
  files['web/data/bw/index.json'] = { n: list.size, s0: { 0: r(S0[0]), 45: r(S0[45]) }, state, names: [...list.keys()] };
  return { id: 'building-wind', t: w.t, params: p0, grid: fig.grid, f: { R: pack16(fig.R), u: pack16(fig.u), v: pack16(fig.v) }, files };
}
