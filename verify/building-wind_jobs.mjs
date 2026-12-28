// 빌딩풍의 긴 계산(선행 영역의 평형, 본 영역, 유입면 시간열)을 검증 표와 화면용 평균장 계산이 함께 쓴다.
// 계산마다 다른 프로세스로 돌리고(GPU 하나를 차례로 씀), 입력이 같으면 tmp/verify-cache/의 결과를 다시 쓴다
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { memo, closure, DIR } from '../scripts/cache.mjs';
import * as P from '../web/sims/building-wind/physics.js';
export const NIT = 2; // 압력 풀이의 되풀이 횟수 (운용 설정)
// 이 모델: 계산마다 다른 프로세스 (GPU 하나를 차례로 쓴다)
let busy = Promise.resolve(), gpuName;
/** 계산에 쓰는 그래픽카드의 이름 (결과를 다시 쓸지 정하는 입력의 하나). 다른 함수보다 먼저 부른다 */
export const adapter = async () => gpuName ??= await sub({ kind: 'adapter' });
export const sub = q => promisify(execFile)(process.execPath, ['verify/building-wind_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28 }).then(r => JSON.parse(r.stdout));
const queue = f => { const job = busy.then(f); busy = job.catch(() => {}); return job; };
export const mine = (q, opt) => memo('bw-run', { files: ['verify/building-wind_run.mjs'], args: q, env: gpuName }, () => queue(() => sub(q)), opt);
/** W2, W4~W5b (명세 22b): 보조 응력만의 가속도, 유입면의 값의 자리, 음수 옮김 */
export const aux = q => memo('bw-aux', { files: ['verify/building-wind_aux.mjs'], args: q, env: gpuName }, () => queue(() => promisify(execFile)(process.execPath, ['verify/building-wind_aux.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28 }).then(r => JSON.parse(r.stdout))));
export const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
/** 계산이 만든 파일(상태, 유입면 시간열)을 결과와 함께 다시 쓴다: 파일이 없거나 바뀌었으면 다시 계산한다 */
async function withFile(name, q, file) {
  const go = opt => memo(name, { files: ['verify/building-wind_run.mjs'], args: q, env: gpuName }, () => queue(async () => { const r = await sub(q); r.sha = sha(file); return r; }), opt);
  let r = await go(); if (!fs.existsSync(file) || sha(file) !== r.sha) r = await go({ fresh: true });
  return r;
}
const tmpf = name => path.relative('.', path.join(DIR, name)), worse = (a, b) => Object.fromEntries(Object.keys({ ...a, ...b }).map(k => [k, Math.max(a[k] ?? 0, b[k] ?? 0)]));
/** 선행 영역의 평형을 적분하는 한 토막 [s]. 토막마다 상태를 저장한다: GPU를 비워야 할 때 멈추면 하던 토막만 다시 한다 (명세 22b) */
export const T_PART = 6000;
const tag = (dir, far, ddx) => `${dir}${far === 1 ? '' : `-far${far}`}${ddx === 4 ? '' : `-ddx${ddx}`}`, more = (far, ddx) => ({ ...(far === 1 ? {} : { far }), ...(ddx === 4 ? {} : { ddx }) });
/** 선행 영역의 평형 상태 (30,000 s)와 그 뒤 1,200 s의 평균. far: 영역의 배수 (B9), ddx: 선행 영역의 Δx [m] */
export async function spin(dir, far = 1, ddx = 4) {
  const n = 30000 / T_PART; let prev = null, worst = {}, r;
  for (let i = 1; i <= n; i++) {
    const state = tmpf(`bw-state-${tag(dir, far, ddx)}${i < n ? `-part${i}` : ''}.bin`);
    r = await withFile('bw-spin', { kind: 'spin', dir, T: T_PART, avg: i < n ? 0 : P.T_AVG, nit: NIT, state, ...(prev ? { from: prev.state, sha: prev.sha } : {}), ...more(far, ddx) }, state);
    worst = worse(worst, r.worst); prev = { state, sha: r.sha };
  }
  return { ...r, worst, state: prev.state };
}
/** B3b: 저장된 평형 상태에서 이어 적분한 12,000 s의 평균 (평형의 판정에만 쓴다. 다른 통계와 유입은 spin의 1,200 s 평균과 상태를 쓴다). 두 토막의 층별 평균을 합친다 */
export const T_EQ = 12000;
export async function equilibrium(sp, dir, ddx = 4) {
  const end = tmpf(`bw-state-${tag(dir, 1, ddx)}-eq1.bin`), q = { kind: 'spin', dir, T: 0, avg: T_EQ / 2, nit: NIT, ...more(1, ddx) };
  const a = await withFile('bw-spin', { ...q, from: sp.state, sha: sp.sha, end }, end), b = await mine({ ...q, from: end, sha: a.sha });
  const av = k => a[k].map((x, i) => 0.5 * (x + b[k][i])), out = { ...a, worst: worse(a.worst, b.worst), halves: [a, b].map(({ wall, first, Us }) => ({ wall, first, Us })), ...(a.yfix && b.yfix ? { yfixes: [a.yfix, b.yfix] } : {}), wall: 0.5 * (a.wall + b.wall), first: 0.5 * (a.first + b.first) };
  for (const k of ['U', 'V', 'Us', 'res', 'sgs']) out[k] = av(k);
  for (const [k, m] of [['su', 'U'], ['sv', 'V'], ['sw', null]]) out[k] = a[k].map((x, i) => Math.sqrt(0.5 * (x * x + b[k][i] ** 2) + (m ? 0.25 * (a[m][i] - b[m][i]) ** 2 : 0)));
  for (const k of ['uy', 'ymax', 'sha']) delete out[k]; return out;
}
/** 선행 영역이 내보내는 면의 시간열 (0.5 s마다, 1,500 s): OpenFOAM의 유입 */
export async function planes(sp, dir) {
  const file = tmpf(`bw-planes-${dir}.bin`);
  return { ...await withFile('bw-planes', { kind: 'planes', dir, state: sp.state, sha: sp.sha, every: 5, file, nit: NIT }, file), file };
}
/** OpenFOAM 사례 하나 (한 번에 하나씩). 사례 폴더의 이름에 입력의 해시를 붙여, 입력이 바뀌면 예전 폴더를 다시 쓰지 않게 한다 */
let ofBusy = Promise.resolve(), ofVer;
export const setFoam = v => { ofVer = v; };
const NP_OF = Math.max(4, Math.min(28, (+process.env.VERIFY_CPUS || 32) - 4)), OF_FILES = ['verify/building-wind_of.mjs', 'verify/openfoam_post.py'];
export function foam(name, p, dir, pl) {
  const q0 = { p, dir, planes: pl.file, sha: pl.sha, dtS: 0.5 }, tag = createHash('sha256').update(JSON.stringify([q0, ofVer, closure(OF_FILES).map(f => sha(f))])).digest('hex').slice(0, 8), q = { name: `${name}-${tag}`, ...q0, np: NP_OF };
  return memo('bw-of', { files: OF_FILES, args: q0, env: ofVer }, () => { const job = ofBusy.then(() => promisify(execFile)(process.execPath, ['verify/building-wind_of.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28 }).then(r => JSON.parse(r.stdout))); ofBusy = job.catch(() => {}); return job; });
}
/** 본 영역의 평균 시간 [s]: 화면에 싣는 평균장, S₀, B4, B6, B9, B10에 쓴다 (2026-12-24 사용자 결정). B7과 B8은 1,200 s (명세의 설정 변경) */
export const T_MAIN = 2400;
/** 풍향마다의 본 영역 평균 시간 [s]: 45°는 표본 오차가 커서 두 배로 한다 (명세 22b) */
export const tMain = dir => dir === 45 ? 2 * T_MAIN : T_MAIN;
/** 화면에 싣는 조합과 그 분모 S₀의 시간 간격 [s]: 모든 조합이 같은 유입 난류(선행 영역의 시간열)를 받게 하나로 맞춘다 (2026-12-25 사용자 결정, 명세의 설정 변경) */
export const DT_MAP = P.DT / 2;
/** 본 영역 계산 (선행 영역의 상태 sp에서 시작). avg: 평균 시간. 쿠랑 수나 확산 수가 1을 넘어 멈추면 Δt를 절반씩 줄여 다시 계산한다 (명세의 설정 표). 결과의 dt가 쓴 값 */
export const main = async (sp, { avg, dt0: first = P.DT, ...q }) => {
  avg ??= tMain(q.dir);
  for (const dt0 of [P.DT, P.DT / 2, P.DT / 4].filter(d => d <= first * 1.001)) { const r = await mine({ kind: 'main', nit: NIT, state: sp.state, sha: sp.sha, ...q, ...(avg === P.T_AVG ? {} : { avg }), ...(dt0 === P.DT ? {} : { dt0 }) }); if (!r.stop) return r; }
  throw new Error(`본 영역 ${JSON.stringify(q)}: Δt = ${P.DT / 4} s에서도 쿠랑 수가 1을 넘는다`);
};
/** 일찍 걸어 두고 나중에 받는 계산: 받기 전에 실패해도 프로세스가 죽지 않게 한다 */
export const keep = q => { q.catch(() => {}); return q; };
/** S₀ [m/s]: 건물이 없는 본 영역 계산의 평가 고도 평균 수평 풍속을 중심부(−160 ≤ x ≤ 256 m, 모든 y)에서 수평 평균한 값 */
export const s0of = r => { const { spd, x } = r.plane, n = x.length; let s = 0, m = 0; spd.forEach((v, c) => { const xx = x[c % n]; if (xx >= -160 && xx <= 256) { s += v; m++; } }); return s / m; };
/**
 * 계산 r의 풍속비 분모 S₀: r과 같은 Δt로 적분한 건물 없는 계산에서 구한다. 선행 영역도 본 영역과 같은 Δt로 적분하므로, Δt가 같아야 유입 바람의 시간열이 같다.
 * base: Δt = P.DT인 건물 없는 계산의 S₀ (이미 구한 값), q: 그 계산의 인자 ({ p: null, dir, far?, avg? })
 */
export const s0for = async (sp, r, base, q) => r.dt > 0.99 * P.DT ? base : s0of(await main(sp, { ...q, dt0: r.dt }));
/** 건물 배치의 인자를 한 가지 꼴로: 기본값(단독, H 80 m, W 40 m, S 24 m)과 쓰이지 않는 S는 뺀다 (같은 배치가 같은 계산으로 저장되게) */
export const canon = ({ layout = 'single', H = 80, W = 40, S = 24 }) => ({ ...(layout !== 'single' ? { layout } : {}), ...(H !== 80 ? { H } : {}), ...(W !== 40 ? { W } : {}), ...((layout === 'two' || layout === 'array') && S !== 24 ? { S } : {}) });
