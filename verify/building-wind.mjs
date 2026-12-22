// 빌딩풍 검증 표. 기준은 docs/specs/22-building-wind.md
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { memo, DIR } from '../scripts/cache.mjs';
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
/** 선행 영역의 평형 상태 (30,000 s)와 그 뒤 1,200 s의 평균. 상태 파일이 없거나 바뀌었으면 다시 계산한다 */
async function spin(dir) {
  const state = path.relative('.', path.join(DIR, `bw-state-${dir}.bin`)), q = { kind: 'spin', dir, T: 30000, avg: P.T_AVG, nit: NIT, state };
  const go = opt => memo('bw-spin', { files: ['verify/building-wind_run.mjs'], args: q, env: gpuName }, () => queue(async () => { const r = await sub(q); r.sha = sha(state); return r; }), opt);
  let r = await go(); if (!fs.existsSync(state) || sha(state) !== r.sha) r = await go({ fresh: true });
  return { ...r, state };
}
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
