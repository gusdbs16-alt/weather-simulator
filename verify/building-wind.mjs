// 빌딩풍 검증 표. 기준은 docs/specs/22-building-wind.md
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { memo, closure, DIR } from '../scripts/cache.mjs';
import * as OF from './openfoam.mjs';
import { row } from './util.mjs';
import * as P from '../web/sims/building-wind/physics.js';
export const title = '빌딩풍';
export let note = '';
const NIT = 2; // 압력 풀이의 되풀이 횟수 (운용 설정)
// 이 모델: 계산마다 다른 프로세스 (GPU 하나를 차례로 쓴다)
let busy = Promise.resolve(), gpuName;
const sub = q => promisify(execFile)(process.execPath, ['verify/building-wind_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28 }).then(r => JSON.parse(r.stdout));
const queue = f => { const job = busy.then(f); busy = job.catch(() => {}); return job; };
const mine = (q, opt) => memo('bw-run', { files: ['verify/building-wind_run.mjs'], args: q, env: gpuName }, () => queue(() => sub(q)), opt);
const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
/** 계산이 만든 파일(상태, 유입면 시간열)을 결과와 함께 다시 쓴다: 파일이 없거나 바뀌었으면 다시 계산한다 */
async function withFile(name, q, file) {
  const go = opt => memo(name, { files: ['verify/building-wind_run.mjs'], args: q, env: gpuName }, () => queue(async () => { const r = await sub(q); r.sha = sha(file); return r; }), opt);
  let r = await go(); if (!fs.existsSync(file) || sha(file) !== r.sha) r = await go({ fresh: true });
  return r;
}
const tmpf = name => path.relative('.', path.join(DIR, name));
/** 선행 영역의 평형 상태 (30,000 s)와 그 뒤 1,200 s의 평균. far: 영역의 배수 (B9) */
async function spin(dir, far = 1) {
  const state = tmpf(`bw-state-${dir}${far === 1 ? '' : `-far${far}`}.bin`);
  return { ...await withFile('bw-spin', { kind: 'spin', dir, T: 30000, avg: P.T_AVG, nit: NIT, state, ...(far === 1 ? {} : { far }) }, state), state };
}
/** 선행 영역이 내보내는 면의 시간열 (0.5 s마다, 1,500 s): OpenFOAM의 유입 */
async function planes(sp, dir) {
  const file = tmpf(`bw-planes-${dir}.bin`);
  return { ...await withFile('bw-planes', { kind: 'planes', dir, state: sp.state, sha: sp.sha, every: 5, file, nit: NIT }, file), file };
}
/** OpenFOAM 사례 하나 (한 번에 하나씩). 사례 폴더의 이름에 입력의 해시를 붙여, 입력이 바뀌면 예전 폴더를 다시 쓰지 않게 한다 */
let ofBusy = Promise.resolve(), ofVer;
const NP_OF = Math.max(4, Math.min(28, (+process.env.VERIFY_CPUS || 32) - 4)), OF_FILES = ['verify/building-wind_of.mjs', 'verify/openfoam_post.py'];
function foam(name, p, dir, pl) {
  const q0 = { p, dir, planes: pl.file, sha: pl.sha, dtS: 0.5 }, tag = createHash('sha256').update(JSON.stringify([q0, ofVer, closure(OF_FILES).map(f => sha(f))])).digest('hex').slice(0, 8), q = { name: `${name}-${tag}`, ...q0, np: NP_OF };
  return memo('bw-of', { files: OF_FILES, args: q0, env: ofVer }, () => { const job = ofBusy.then(() => promisify(execFile)(process.execPath, ['verify/building-wind_of.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28 }).then(r => JSON.parse(r.stdout))); ofBusy = job.catch(() => {}); return job; });
}
/** 본 영역 계산 (선행 영역의 상태 sp에서 시작). 쿠랑 수나 확산 수가 1을 넘어 멈추면 Δt를 절반씩 줄여 다시 계산한다 (명세의 설정 표). 결과의 dt가 쓴 값 */
const main = async (sp, q) => {
  for (const dt0 of [P.DT, P.DT / 2, P.DT / 4]) { const r = await mine({ kind: 'main', nit: NIT, state: sp.state, sha: sp.sha, ...q, ...(dt0 === P.DT ? {} : { dt0 }) }); if (!r.stop) return r; }
  throw new Error(`본 영역 ${JSON.stringify(q)}: Δt = ${P.DT / 4} s에서도 쿠랑 수가 1을 넘는다`);
};
const dts = r => Math.abs(r.dt / P.DT - 1) > 1e-6 ? `, Δt = ${+r.dt.toFixed(4)} s` : '';
/**
 * B6 영역(−80 ≤ x ≤ 200 m, |y| ≤ 120 m, 평가 고도)의 값: 셀 중심 "x,y" → { R (풍속비), u (평균 u / U_r), x, y }. 건물 안의 셀은 뺀다.
 * f: { x, y (셀 중심의 목록), spd, u } — 이 모델은 plane의 격자 꼴(x, y가 축), OpenFOAM은 점 목록
 */
const key = (x, y) => `${x.toFixed(2)},${y.toFixed(2)}`;
function field(f, ur, p) {
  const bx = p ? P.boxes(p) : [], out = new Map(), grid = f.spd.length !== f.x.length, n = grid ? f.x.length : 1;
  f.spd.forEach((sp, c) => {
    const x = grid ? f.x[c % n] : f.x[c], y = grid ? f.y[Math.floor(c / n)] : f.y[c];
    if (x < -80 || x > 200 || Math.abs(y) > 120 || bx.some(b => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && P.ZE < b.h)) return;
    out.set(key(x, y), { R: sp / ur, u: f.u[c] / ur, x, y });
  });
  return out;
}
const fieldOf = (r, p) => field(r.plane, r.ur, p);
/** 두 장의 견줌 (b가 기준): 적중률(|a − b| ≤ 0.25|b| 또는 ≤ 0.10), 풍속비 최댓값과 그 비, 차의 제곱평균제곱근과 최댓값 */
function compare(a, b) {
  if (a.size !== b.size) throw new Error(`견줄 칸 수가 다르다: ${a.size}, ${b.size}`);
  let hit = 0, ma = 0, mb = 0, s2 = 0, mx = 0;
  for (const [k, v] of b) { const w = a.get(k); if (!w) throw new Error(`칸 ${k}가 없다`); const d = Math.abs(w.R - v.R); if (d <= Math.max(0.25 * Math.abs(v.R), 0.10)) hit++; ma = Math.max(ma, w.R); mb = Math.max(mb, v.R); s2 += d * d; mx = Math.max(mx, d); }
  return { n: b.size, hit: hit / b.size, ma, mb, peak: ma / mb - 1, rms: Math.sqrt(s2 / b.size), max: mx };
}
/** 후류 길이 L_r [m]: y = 0 (양옆 두 칸 평균), 건물 뒷면(x = D/2)부터 ⟨u⟩가 음에서 양으로 바뀌는 곳까지. 없으면 NaN */
function wake(f) {
  const col = new Map(); for (const v of f.values()) if (Math.abs(v.y) < 2.1 && v.x > P.D / 2) col.set(v.x, (col.get(v.x) ?? 0) + v.u / 2);
  const xs = [...col.keys()].sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) { const a = col.get(xs[i - 1]), b = col.get(xs[i]); if (a < 0 && b >= 0) return xs[i - 1] + (xs[i] - xs[i - 1]) * a / (a - b) - P.D / 2; }
  return NaN;
}
/** 두 건물 통로 중심(|x| < 2 m, |y| < 2 m의 네 칸)의 풍속비 */
const gap = f => { let s = 0, n = 0; for (const v of f.values()) if (Math.abs(v.x) < 2.1 && Math.abs(v.y) < 2.1) { s += v.R; n++; } return s / n; };
const e = v => v.toExponential(1), p1 = v => `${(v * 100).toFixed(1)} %`, f2 = v => v.toFixed(2), f3 = v => v.toFixed(3);
const US2 = P.US0 ** 2;

export default async () => {
  const rows = []; gpuName = await sub({ kind: 'adapter' });
  note = `\n이 모델의 값은 화면과 같은 단정밀도 WebGPU 코드로 구했다 (계산한 GPU: ${gpuName}). 압력 풀이의 되풀이는 단계마다 ${NIT}번이다.\n`;
  // ── 정확해 (B1, B1b, B3)와 압력 풀이 (B2b)
  const tg = (plane, n, da = null, db = null, dtf = 1) => mine({ kind: 'tg', plane, n, da, db, dtf });
  const b1 = ['xy', 'yz', 'zx'].map(pl => [pl, tg(pl, 64), tg(pl, 32)]);
  const b1b = [['xy, 두 방향 모두 늘인 격자', tg('xy', 64, 'ratio', 'ratio')], ['yz, y만 늘인 격자', tg('yz', 64, 'ratio')], ['zx, z에 아래 칸 꼴 (Δt = 0.5 s)', tg('zx', 64, 'low', null, 0.5)], ['yz, z에 아래 칸 꼴 (Δt = 0.5 s)', tg('yz', 64, null, 'low', 0.5)]];
  const b3 = [['y', false], ['z', false], ['y', true], ['z', true]].map(([normal, vary]) => [normal, vary, mine({ kind: 'po', normal, vary })]);
  for (const [pl, a, b] of b1) {
    const r = await a, c = await b;
    rows.push(row(`B1 테일러–그린 소용돌이 (${pl} 평면, 64칸): 운동에너지가 1/e일 때 max|u − 정확해| / 최대 속도 (발산 ${e(r.div)})`, '0', e(r.err), '1 % 이하', r.err <= 0.01));
    rows.push(row(`B1 격자 수렴 (${pl} 평면): 32칸 오차 / 64칸 오차`, '4 (2차)', `${f2(c.err / r.err)} (${e(c.err)}, ${e(r.err)})`, '4 이상', c.err / r.err >= 4));
  }
  for (const [nm, a] of b1b) { const r = await a; rows.push(row(`B1b 늘인 격자의 테일러–그린 소용돌이 (${nm}): 오차 / 최대 속도`, '0', e(r.err), '3 % 이하', r.err <= 0.03)); }
  for (const [normal, vary, a] of b3) {
    const r = await a, sum = (r.lo + r.hi) / r.fh - 1;
    rows.push(row(`B3 층류 채널 (벽이 ${normal}에 수직, ${vary ? '2~6 m 격자' : '4 m 균일'}): max|u − 푸아죄유 해| / 중심 속도; 두 벽의 응력 합 / (f h) − 1`, '0; 0', `${e(r.err)}; ${e(sum)} (${f3(r.lo)}, ${f3(r.hi)} m² s⁻²)`, '2 % 이하; ±1 %', r.err <= 0.02 && Math.abs(sum) <= 0.01 && r.lo > 0 && r.hi > 0));
  }
  // ── 선행 영역의 평형 (B3b, B3c)
  const sp = await spin(0), { z, zf } = sp, nz = z.length, Lz = zf[nz];
  // OpenFOAM 사례는 CPU로 오래 걸리므로(사례마다 몇 시간) 유입면이 준비되는 대로 걸어 두고, 그동안 GPU 계산을 한다. 결과는 B6에서 받는다
  const keep = q => { q.catch(() => {}); return q; }, haveOF = await OF.have(), foams = new Map(); if (haveOF) ofVer = await OF.version();
  const OFC = [['기본 배치', 'base', {}, 0], ['단독, H 120 m', 'h120', { H: 120 }, 0], ['두 건물, S 16 m', 'two16', { layout: 'two', S: 16 }, 0], ['두 건물, S 24 m', 'two24', { layout: 'two', S: 24 }, 0], ['두 건물, S 64 m', 'two64', { layout: 'two', S: 64 }, 0],
    ['저층부 위 고층', 'podium', { layout: 'podium' }, 0], ['블록 배열', 'array', { layout: 'array' }, 0], ['기본 배치, 풍향 45°', 'base45', {}, 45]];
  const startOF = (s0, dir) => { if (!haveOF) return; const pl = keep(planes(s0, dir)); for (const [, id, p, d] of OFC) if (d === dir) foams.set(id, keep(pl.then(f => foam(id, p, dir, f)))); };
  startOF(sp, 0);
  {
    const tot = k => sp.sgs[k] + (k ? (sp.res[k - 1] * (z[k] - zf[k]) + sp.res[k] * (zf[k] - z[k - 1])) / (z[k] - z[k - 1]) : 0); // 면 k를 지나는 응력: 아격자·벽 + 분해된 것 (셀 중심 값을 면으로 보간)
    let dmax = 0, at = 0; for (let k = 1; k < nz; k++) if (zf[k] >= 20 && zf[k] <= 300) { const d = Math.abs(tot(k) / US2 - (1 - zf[k] / Lz)); if (d > dmax) { dmax = d; at = zf[k]; } }
    rows.push(row(`B3b 선행 영역의 평형 (30,000 s 뒤 ${P.T_AVG} s 평균): 평균 지면 응력 / u*₀²`, '1', f3(sp.wall), '±3 %', Math.abs(sp.wall - 1) <= 0.03));
    rows.push(row('B3b 분해된 응력 + 아격자 응력과 u*₀²(1 − z/L_z)의 차 / u*₀² (z = 20~300 m의 최댓값, 그 고도)', '0', `${f3(dmax)} (${at.toFixed(0)} m)`, '0.1 이하', dmax <= 0.1));
    rows.push(row('B3b 첫 칸(0.5 m)의 평균 풍속 / 로그 법칙', '1', f3(sp.first), '±10 %', Math.abs(sp.first - 1) <= 0.1));
    let rmax = 0, zr = 0; for (let k = 0; k < nz; k++) if (z[k] >= 2.5 - 1e-9 && z[k] <= 60) { const r = sp.Us[k] / P.logwind(z[k]) - 1; if (Math.abs(r) > Math.abs(rmax)) { rmax = r; zr = z[k]; } }
    rows.push(row(`B3c 평균 풍속 / 로그 법칙 − 1 (z = 2.5~60 m에서 가장 큰 값, 그 고도). 고도 2.5, 10, 40, 100 m의 풍속 ${[2, 7, 16, 31].map(k => f2(sp.Us[k])).join(', ')} m/s (z = ${[2, 7, 16, 31].map(k => z[k].toFixed(1)).join(', ')} m)`, '0', `${p1(rmax)} (${zr.toFixed(1)} m)`, '±15 %', Math.abs(rmax) <= 0.15));
    rows.push(row('B3c 고도 40 m 평균 풍속의 y 방향 편차 (최대)', '0', p1(sp.ymax), '±5 %', sp.ymax <= 0.05));
    rows.push(row('선행 영역의 쿠랑 수, 확산 수 (최댓값)', '–', `${f2(sp.worst.cfl)}, ${f2(sp.worst.diff)}`, '1 이하', sp.worst.cfl <= 1 && sp.worst.diff <= 1));
  }
  // ── 압력 풀이 (B2b)와 발산 (B2)
  const pr = []; for (const grid of ['drv', 'base', 'two']) for (const rhs of ['smooth', 'op']) pr.push([grid, rhs, mine({ kind: 'pr', grid, rhs, ...(rhs === 'op' ? { state: sp.state, sha: sp.sha } : {}) })]);
  const names = { drv: '선행 영역', base: '기본 배치', two: '두 건물 (H 120 m, W 72 m, S 16 m)' };
  for (const [grid, rhs, a] of pr) {
    const r = await a;
    rows.push(row(`B2b 압력 풀이의 수렴 (${names[grid]}, ${rhs === 'op' ? '운용 중의 우변' : '매끄러운 우변'}): 되풀이 5~15번째 잔차 감소 비의 기하평균 (잔차 ${e(r.r[5])} → ${e(r.r[15])}); 후방 오차`, '–', `${f3(r.rate)}; ${e(r.back)}`, '0.3 이하; 10⁻⁶ 이하', r.rate <= 0.3 && r.back <= 1e-6));
  }
  const b2 = [['기본 배치', {}], ['두 건물 (H 120 m, W 72 m, S 16 m)', { layout: 'two', H: 120, W: 72, S: 16 }]].map(([nm, p]) => [nm, mine({ kind: 'main', p, state: sp.state, sha: sp.sha, steps: 1000, every: 100, nit: NIT, limit: 9 })]);
  for (const [nm, a] of b2) { const r = await a; rows.push(row(`B2 투영 뒤의 발산 (${nm}, 난류 유입, 1,000단계): max|Σ A u|Δt/V (쿠랑 수 최대 ${f2(r.worst.cfl)})`, '0', e(r.worst.div), '10⁻⁴ 이하', r.worst.div <= 1e-4)); }
  // ── 건물이 없는 본 영역 (B4): 풍향 0°와 45°
  const sp45 = await spin(45); startOF(sp45, 45);
  const empty = [[0, main(sp, { p: null, dir: 0 })], [45, main(sp45, { p: null, dir: 45 })]];
  for (const [dir, a] of empty) {
    const r = await a, { nx, zc } = r, ur = r.ur, kz = [...zc.keys()].filter(k => zc[k] >= 2.5 - 1e-9 && zc[k] <= 200); let du = 0, dv = 0;
    for (const k of kz) for (let i = 0; i < nx; i++) {
      if (r.xf[i] >= -160 && r.xf[i] <= 256) du = Math.max(du, Math.abs(r.ymean.u[i + nx * k] - r.ymean.u[nx * k]) / ur);
      if (r.xc[i] >= -160 && r.xc[i] <= 256) dv = Math.max(dv, Math.abs(r.ymean.v[i + nx * k] - r.ymean.v[nx * k]) / ur);
    }
    rows.push(row(`B4 건물이 없는 본 영역 (풍향 ${dir}°, ${P.T_AVG} s 평균): x = −160~256 m, z = 2.5~200 m에서 y 평균 ⟨u⟩, ⟨v⟩와 유입면 값의 차 / U_r (U_r = ${f2(ur)} m/s, 쿠랑 수 최대 ${f2(r.worst.cfl)}${dts(r)})`, '0', `${p1(du)}, ${p1(dv)}`, '5 % 이하', du <= 0.05 && dv <= 0.05));
    const worst = q => { let m = 0, at = 0; for (const k of kz) { const d = r.x0[q][k] / r.inflow[q][k] - 1; if (Math.abs(d) > Math.abs(m)) { m = d; at = zc[k]; } } return [m, at]; }, tb = ['su', 'sv', 'sw', 'uw'].map(worst);
    rows.push(row(`B4 x = 0의 σ_u, σ_v, σ_w, −⟨u′w′⟩ / 유입면 값 − 1 (풍향 ${dir}°, z = 2.5~200 m에서 가장 큰 값과 그 고도)`, '0', tb.map(([m, at]) => `${p1(m)} (${at.toFixed(0)} m)`).join(', '), '±25 %', tb.every(([m]) => Math.abs(m) <= 0.25)));
    const ym = r.uy.reduce((x, y) => x + y) / r.uy.length, dy = Math.max(...r.uy.map(x => Math.abs(x / ym - 1)));
    rows.push(row(`B4 고도 40 m, x = 0의 ⟨u⟩(y)의 편차 (풍향 ${dir}°, 최대)`, '0', p1(dy), '±5 %', dy <= 0.05));
  }
  // ── 평균 시간 (B10): 기본 배치의 1,200 s 평균과 2,400 s 평균
  const base = keep(main(sp, { p: {}, dir: 0 }));
  {
    const r = await base, c = compare(fieldOf(r, {}), fieldOf(await main(sp, { p: {}, dir: 0, avg: 2 * P.T_AVG }), {}));
    rows.push(row(`B10 평균 시간 2배 (기본 배치, B6 영역 ${c.n}칸${dts(r)}): 풍속비 차의 제곱평균제곱근; 최댓값`, '0', `${f3(c.rms)}; ${f3(c.max)}`, '0.03 이하; 0.15 이하', c.rms <= 0.03 && c.max <= 0.15));
  }
  // ── 격자 민감도 (B8): 모든 간격을 절반으로
  {
    const r = await base, fine = await main(sp, { p: {}, dir: 0, m: 2 }), c = compare(fieldOf(r, {}), fieldOf(fine, {}));
    rows.push(row(`B8 격자 민감도 (기본 배치, 간격 절반 ${fine.nx}×${fine.ny}×${fine.nz}칸, Δt = ${+fine.dt.toFixed(4)} s; B6 영역 ${c.n}칸): 적중률; 풍속비 최댓값 (4 m 격자 ${f2(c.ma)}, 2 m 격자 ${f2(c.mb)})의 차`, '1; 0', `${f3(c.hit)}; ${p1(c.peak)}`, '0.80 이상; ±10 %', c.hit >= 0.8 && Math.abs(c.peak) <= 0.1));
  }
  // ── 영역 민감도 (B9): 옆·위·하류 거리 1.5배. 선행 영역도 같은 단면으로 새로 평형까지 계산한다
  {
    const big = { 0: keep(spin(0, 1.5)), 45: keep(spin(45, 1.5)) }, std = { 0: sp, 45: sp45 };
    const cases = [['두 건물 (H 120 m, W 72 m, S 16 m)', { layout: 'two', H: 120, W: 72, S: 16 }, 0], ['기본 배치', {}, 0], ['블록 배열 (W 56 m, S 40 m), 풍향 45°', { layout: 'array', W: 56, S: 40 }, 45]];
    for (const [nm, p, dir] of cases) {
      const a = await (nm === '기본 배치' ? base : main(std[dir], { p, dir })), b = await main(await big[dir], { p, dir, far: 1.5 }), c = compare(fieldOf(a, p), fieldOf(b, p));
      rows.push(row(`B9 영역 민감도 (${nm}${dts(a)}; 큰 영역 ${b.nx}×${b.ny}×${b.nz}칸${dts(b)}): 풍속비 최댓값 (${f2(c.ma)}, 큰 영역 ${f2(c.mb)})의 차; 적중률`, '0; 1', `${p1(c.peak)}; ${f3(c.hit)}`, '±5 %; 0.90 이상', Math.abs(c.peak) <= 0.05 && c.hit >= 0.9));
    }
  }
  // ── OpenFOAM과 비교 (B6)
  if (haveOF) {
    const std = { 0: sp, 45: sp45 }, gaps = [];
    const jobs = OFC.map(([nm, id, p, dir]) => [nm, id, p, dir, keep(id === 'base' ? base : main(std[dir], { p, dir })), foams.get(id)]);
    for (const [nm, id, p, dir, ma, fa] of jobs) {
      const r = await ma, o = await fa, a = fieldOf(r, p), b = field(o, r.ur, p), c = compare(a, b);
      rows.push(row(`B6 OpenFOAM ${o.version}과 비교 (${nm}${dts(r)}; OpenFOAM ${o.cells.toLocaleString('en-US')}칸, 표본 ${o.n}개; B6 영역 ${c.n}칸): 적중률; 풍속비 최댓값 (이 모델 ${f2(c.ma)}, OpenFOAM ${f2(c.mb)})의 차`, '1; 0', `${f3(c.hit)}; ${p1(c.peak)}`, '0.80 이상; ±10 %', c.hit >= 0.8 && Math.abs(c.peak) <= 0.1));
      if (dir === 0 && (p.layout ?? 'single') === 'single') { const la = wake(a), lb = wake(b); rows.push(row(`B6 후류 길이 L_r (${nm}): 이 모델 / OpenFOAM − 1 (${la.toFixed(1)} m, ${lb.toFixed(1)} m)`, '0', p1(la / lb - 1), '±25 %', Math.abs(la / lb - 1) <= 0.25)); }
      if (p.layout === 'two') gaps.push([p.S, gap(a), gap(b)]);
    }
    const ord = q => [...gaps].sort((x, y) => x[q] - y[q]).map(x => x[0]).join(' < ');
    rows.push(row(`B6 두 건물 통로 중심의 풍속비 (S = ${gaps.map(g => g[0]).join(', ')} m): 이 모델 ${gaps.map(g => f2(g[1])).join(', ')}; OpenFOAM ${gaps.map(g => f2(g[2])).join(', ')}. 풍속비가 커지는 S의 순서`, ord(2), ord(1), '같은 순서', ord(1) === ord(2)));
  } else rows.push(row('B6 OpenFOAM과 비교', '–', 'OpenFOAM을 찾지 못함', '–', false));
  // ── 풍동 실험 (B7): AIJ Case A. 측정 자료는 저장소에 넣지 않는다 (verify/aij_extract.py로 만든 JSON을 읽는다)
  const AIJ = process.env.BW_AIJ || 'tmp/bw-lit/aij/caseA.json';
  if (fs.existsSync(AIJ)) {
    const A = JSON.parse(fs.readFileSync(AIJ, 'utf8')), b = P.D, lin = (arr, zq) => { const k = z.findIndex(x => x > zq), w = (zq - z[k - 1]) / (z[k] - z[k - 1]); return arr[k - 1] * (1 - w) + arr[k] * w; };
    // 속도 척도: 측정 분포에 일정한 수 c를 곱해 z = 2b의 풍속을 선행 영역과 같게 한다 (M은 비이므로 c에 무관). 변동의 배수 s: z = 2b에서 σ_u/U = 0.180
    const i2 = A.inflow.zb.findIndex(x => Math.abs(x - 2) < 1e-9), Ud = lin(sp.Us, 2 * b), c = Ud / A.inflow.U[i2], s = 0.180 * Ud / lin(sp.su, 2 * b);
    const q = { dir: 0, up: 10, z0g: +(5.3e-5 * b).toFixed(5), mix: { z: A.inflow.zb.map(x => x * b), U: A.inflow.U.map(u => +(u * c).toFixed(4)), s: +s.toFixed(4) }, level: 0.125 * b };
    const full = await main(sp, { p: {}, ...q }), emp = await main(sp, { p: null, ...q });
    // 수평면 값의 이중 선형 보간 (셀 중심 값), 평균 속도 벡터의 크기
    const mag = (r, x, y) => {
      const { xc, yc, nx } = r, i = Math.max(1, xc.findIndex(v => v > x)), j = Math.max(1, yc.findIndex(v => v > y)), wx = (x - xc[i - 1]) / (xc[i] - xc[i - 1]), wy = (y - yc[j - 1]) / (yc[j] - yc[j - 1]);
      const f = a => (a[i - 1 + nx * (j - 1)] * (1 - wx) + a[i + nx * (j - 1)] * wx) * (1 - wy) + (a[i - 1 + nx * j] * (1 - wx) + a[i + nx * j] * wx) * wy;
      return Math.hypot(f(r.level.u), f(r.level.v));
    };
    const uin = emp.yc.reduce((a, y) => a + mag(emp, 0, y), 0) / emp.yc.length; let hitN = 0, mm = [0, 0, 0], mo = [0, 0, 0];
    for (const [xb, yb, U, V] of A.points) {
      const o = Math.hypot(U, V) / A.uin, m = 0.5 * (mag(full, xb * b, yb * b) + mag(full, xb * b, -yb * b)) / uin;
      if (Math.abs(m - o) <= Math.max(0.25 * o, 0.10)) hitN++; if (m > mm[0]) mm = [m, xb, yb]; if (o > mo[0]) mo = [o, xb, yb];
    }
    // 건물이 없는 계산의 x = 0: 유입 분포가 건물 자리까지 얼마나 유지되는가 (합격 기준 아님)
    const kz = zq => emp.zc.findIndex(v => v > zq), U0 = k => emp.ymean.u[emp.ix + emp.nx * k], k2 = kz(2 * b), w2 = (2 * b - emp.zc[k2 - 1]) / (emp.zc[k2] - emp.zc[k2 - 1]), at2 = f => f(k2 - 1) * (1 - w2) + f(k2) * w2;
    const info = `건물이 없는 계산의 x = 0에서 U(2b)/U(0.125b) = ${f2(at2(U0) / uin)} (측정 ${f2(A.inflow.U[i2] / A.uin)}), σ_u/U(2b) = ${f3(at2(k => emp.x0.su[k]) / at2(U0))} (측정 ${f3(A.inflow.su[i2] / A.inflow.U[i2])}); 변동의 배수 s = ${f2(s)}`;
    rows.push(row(`B7 AIJ Case A 풍동 실험 (1:1:2 건물, z = 0.125b의 ${A.points.length}점${dts(full)}): 적중률. ${info}`, '1', f3(hitN / A.points.length), '0.66 이상', hitN / A.points.length >= 0.66));
    rows.push(row(`B7 M의 최댓값 / 측정 − 1 (이 모델 ${f2(mm[0])}, x/b = ${mm[1]}, y/b = ${mm[2]}; 측정 ${f2(mo[0])}, x/b = ${mo[1]}, y/b = ${mo[2]})`, '0', p1(mm[0] / mo[0] - 1), '±15 %', Math.abs(mm[0] / mo[0] - 1) <= 0.15));
  } else rows.push(row('B7 AIJ Case A 풍동 실험', '–', `측정 자료(${AIJ})가 없음`, '–', false));
  // ── 대칭 (B5)과 기준 풍속 불변 (B11)
  {
    const r = await mine({ kind: 'sym', steps: 300, nit: NIT });
    rows.push(row('B5 거울 대칭 (단독 건물, 난류 없는 유입, 300단계): max(|Δu|, |Δv|, |Δw|) / U_r', '0', `${e(r.du)}, ${e(r.dv)}, ${e(r.dw)}`, '10⁻⁴ 이하', Math.max(r.du, r.dv, r.dw) <= 1e-4));
    const a = await mine({ kind: 'scale', a: 0.5, b: 2, steps: 200, state: sp.state, sha: sp.sha, nit: NIT }), b = await mine({ kind: 'scale', a: 1, b: 3, steps: 50, state: sp.state, sha: sp.sha, nit: NIT });
    rows.push(row('B11 기준 풍속 불변 (가) u*₀ = 0.25, 1.0 m/s, 200단계: max|4u₁ − u₂| / max|u₂|', '0', e(a.err), '10⁻⁵ 이하', a.err <= 1e-5));
    rows.push(row('B11 기준 풍속 불변 (나) u*₀ = 0.5, 1.5 m/s, 50단계: max|3u₁ − u₂| / max|u₂|', '0', e(b.err), '10⁻⁴ 이하', b.err <= 1e-4));
  }
  return rows;
};
