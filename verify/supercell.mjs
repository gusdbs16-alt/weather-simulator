// 슈퍼셀 검증 표. 기준은 docs/specs/11-supercell.md
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { memo } from '../scripts/cache.mjs';
import { row, pct, python, pyVersion } from './util.mjs';
import * as CM1 from './cm1.mjs';
import * as P from '../web/sims/convective-cell/physics.js';
export const title = '슈퍼셀과 연직 시어';
export let note = '';
const L = 192; // 영역 [km]
// 이 모델: 계산마다 다른 프로세스 (GPU 하나를 차례로 쓴다)
let busy = Promise.resolve(), gpuName;
const sub = q => promisify(execFile)(process.execPath, ['verify/supercell_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 26 }).then(r => JSON.parse(r.stdout)); // 이 프로세스는 GPU를 잡지 않는다
/** 기간 (a, b] 분의 평균 (5분 출력) */
const avg = (series, key, a, b, f = v => v) => { const s = series.filter(r => r.t > a * 60 && r.t <= b * 60 && r[key] != null).map(r => f(r[key])); return s.length ? s.reduce((x, y) => x + y) / s.length : NaN; };
const mine = q => memo('sc-run', { files: ['verify/supercell_run.mjs'], args: q, env: gpuName }, () => {
  const job = busy.then(() => sub(q));
  busy = job.catch(() => {}); return job;
});
// CM1 r22.0 설정 (명세 11 "기준을 정한 과정"). 사운딩은 명세 13과 같고, 바람은 좌표의 속도를 뺀 값
const out = { output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0 };
const phys = { cm1setup: 1, sgsmodel: 2, tconfig: 1, ptype: 1, eqtset: 2, efall: 0, idiss: 0, isnd: 7, iwnd: 0, iinit: 1, bbc: 1, tbc: 1, irdamp: 1, hrdamp: 0, zd: '15000.0', rdalpha: '3.3333333333e-3', isfcflx: 0, sfcmodel: 0, ipbl: 0, icor: 0, imove: 0, umove: '0.0', vmove: '0.0', advwenos: 0, idiff: 0, horizturb: 0 };
const per = { wbc: 1, ebc: 1, sbc: 1, nbc: 1 };
const sc = (n, bc, dt = 6, tmax = 7200, dx = 1000) => ({ nx: n, ny: n, nz: 40, dx: dx.toFixed(1), dy: dx.toFixed(1), dz: '500.0', dtl: dt.toFixed(3), timax: tmax.toFixed(1), tapfrq: '300.0', rstfrq: `-${tmax.toFixed(1)}`, statfrq: '60.0', ...phys, ...bc, ...out });
const snd = (q, u) => CM1.soundingText(P.sounding(q / 1000), 1e5, { top: 20500, u });
const tanh = (Us, um) => z => Us * Math.tanh(z / 3000) - um;
// 곡선 호도그래프 (physics.js hodograph와 같은 식): 2 km까지 반지름 7f의 사분원, 6 km까지 u가 24f 더 커짐. f = U_s/30
const curved = (Us, cx, cy) => { const f = Us / 30, t = CM1.soundingText(P.sounding(0.014), 1e5, { top: 20500 }).trim().split('\n'); return t.map((l, i) => { if (!i) return l; const c = l.trim().split(/\s+/), z = +c[0], a = Math.PI / 2 * Math.min(z / 2000, 1); c[3] = (f * (7 * (1 - Math.cos(a)) + 24 * Math.min(Math.max(z - 2000, 0) / 4000, 1)) - cx).toFixed(4); c[4] = (f * 7 * Math.sin(a) - cy).toFixed(4); return c.join(' '); }).join('\n') + '\n'; };
// CM1은 한 번에 VERIFY_JOBS/16개만 돌린다 (CPU보다 많은 OpenMP 스레드를 띄우면 서로 기다리느라 수십 배 느려진다)
const LANES = Math.max(1, Math.floor((+process.env.VERIFY_JOBS || 32) / 16)), queue = []; let running = 0;
const lane = async f => { while (running >= LANES) await new Promise(r => queue.push(r)); running++; try { return await f(); } finally { running--; queue.shift()?.(); } };
const cm1 = async (name, text) => {
  const nc = await lane(() => CM1.run(name, 'supercell', sc(192, per), text, { threads: 16 }));
  return memo('sc-cm1', { files: ['verify/supercell_cm1.py'], args: { name, run: createHash('sha256').update(fs.readFileSync(nc.replace(/cm1out\.nc$/, 'key.json'))).digest('hex') }, env: pyVersion() }, async () => JSON.parse(await python(['verify/supercell_cm1.py', nc])));
};
// CM1 진단의 이름을 이 모델과 맞춘다: 직선 호도그래프는 반평면에서 찾은 폭풍
const cmRows = (rows, straight) => rows.map(r => ({ ...r, ...(straight ? { cyc: r.cycH, anti: r.antiH, scyc: r.scycH, santi: r.santiH, cycs: r.cycsH, antis: r.antisH } : {}), corr: r.corrS }));

const PER = [[30, 60], [60, 90], [90, 120]], f1 = v => v.toFixed(1), f0 = v => v.toFixed(0), e = v => v.toExponential(1);
const three = (s, key, g = v => v) => PER.map(([a, b]) => avg(s, key, a, b, g));
const rel = (a, r) => a.map((v, i) => v / r[i] - 1), within = (x, tol) => x.every(v => Math.abs(v) <= tol), list = (a, g = f1) => a.map(g).join(', ');
const dist = (p, q) => { const d = [0, 1].map(i => { const x = Math.abs(p[i] - q[i]) / 1000 % L; return Math.min(x, L - x); }); return Math.hypot(...d); };
const rainAt = s => s.at(-1).rain / 1e9; // 2시간 누적 강수 [Mt]
/**
 * 95~120분의 6개 시각에서 구한 위치 차이의 평균 [km]과 시각 수 (두 모델 모두 세포가 있는 시각만). pos: 'cycs' 또는 'antis' (세포 목록, 강한 순서).
 * 한 시각의 위치 차이는 각 모델의 가장 강한 세포에서 상대 모델의 가장 가까운 세포까지의 거리 둘 가운데 큰 값이다 (명세 11 '두 폭풍의 위치')
 */
const where = (a, r, pos) => {
  const d = [], near = (p, list) => Math.min(...list.map(q => dist(p, q)));
  for (let t = 5700; t <= 7200; t += 300) { const x = a.find(o => o.t === t)?.[pos], y = r.find(o => o.t === t)?.[pos]; if (x?.length && y?.length) d.push(Math.max(near(x[0], y), near(y[0], x))); }
  return { d: d.length ? d.reduce((s, v) => s + v) / d.length : NaN, n: d.length };
};

export default async () => {
  const rows = []; gpuName = await sub({ kind: 'adapter' }); const have = CM1.have();
  note = `\n이 모델의 값은 화면과 같은 단정밀도 WebGPU 코드로 구했다 (계산한 GPU: ${gpuName}). CM1 r22.0의 설정은 \`verify/supercell.mjs\`의 \`sc\`, 진단은 \`verify/supercell_cm1.py\`다. 세 값은 30~60분, 60~90분, 90~120분의 평균이다. 위치와 누적 강수는 움직이는 좌표의 값이다.\n`;
  const cases = { s0: [{ Us: 0 }, tanh(0, 0)], s10: [{ Us: 10 }, tanh(10, 5)], s20: [{ Us: 20 }, tanh(20, 10)], s30: [{ Us: 30 }, tanh(30, 15)], s40: [{ Us: 40 }, tanh(40, 20)], c30: [{ Us: 30, shape: 'curved' }, null] };
  // CM1을 먼저 띄우고 (CPU) 이 모델의 계산을 차례로 (GPU)
  const ref = {}; for (const [k, [p, u]] of Object.entries(cases)) ref[k] = have ? cm1(`supercell-${k}`, u ? snd(14, u) : curved(30, 12.5, 3)).then(r => cmRows(r, !p.shape)) : null;
  const A = {}; for (const [k, [p]] of Object.entries(cases)) A[k] = mine({ kind: 'run', p: { shape: 'straight', ...p }, opt: { T: 7200 } });
  const mom = ['straight', 'curved'].map(shape => mine({ kind: 'run', p: { Us: 30, shape }, opt: { T: 3600, damp: false } }));
  const s1 = ['x', 'y'].map(axis => [mine({ kind: 'twoD', axis }), mine({ kind: 'oneStep', axis })]), s2 = ['straight', 'curved'].map(shape => mine({ kind: 'rest', shape })), s11 = mine({ kind: 'analytic' });

  for (const [i, axis] of ['x', 'y'].entries()) {
    const [a, b] = await Promise.all(s1[i]), nm = axis === 'x' ? 'y로 균일' : 'x로 균일 (바람도 y 방향)';
    rows.push(row(`S1 (가) 배정밀도 2차원 솔버와 일치 (${nm}, 난류 없음, 30분): w, θ_m′ 차이 / 최댓값`, '0', `${e(a.w)}, ${e(a.th)}`, '1 % 이하', a.w <= 0.01 && a.th <= 0.01));
    rows.push(row(`S1 (나) 30분 상태에서 난류를 켜고 1분 (${nm}): w, θ_m′ 변화량의 차이 / 2차원 변화량 최댓값 (K > 0인 w면 ${b.nK}개)`, '0', `${e(b.w)}, ${e(b.th)}`, '1 % 이하', b.w <= 0.01 && b.th <= 0.01 && b.nK > 0));
  }
  for (const [i, shape] of ['직선', '곡선'].entries()) {
    const r = await s2[i]; rows.push(row(`S2 기본장 유지 (${shape} U_s = 40 m/s, 기포 없음, 1시간): 최대 |w|, |u − ū|, |v − v̄| [m/s], 최대 K_m [m²/s]`, '0', `${e(r.w)}, ${e(r.u)}, ${e(r.v)}, ${r.K}`, '10⁻⁴ 이하, K_m = 0', Math.max(r.w, r.u, r.v) <= 1e-4 && r.K === 0));
  }
  const R = {}; for (const k in A) R[k] = await A[k];
  for (const [k, nm] of [['s30', '기본 설정 (직선 U_s = 30 m/s)'], ['c30', '곡선 U_s = 30 m/s']]) {
    const r = R[k]; rows.push(row(`S3 보존 (${nm}, 2시간): 건조 공기 질량, 물 + 지면 강수의 상대 오차, 음수 셀 (음수 보정으로 는 물 ${e(r.made)} kg)`, '0', `${e(r.mass)}, ${e(r.water)}, ${r.neg}`, '10⁻⁶, 10⁻⁵ 이하, 0', r.mass <= 1e-6 && r.water <= 1e-5 && r.neg === 0));
  }
  for (const [i, nm] of ['직선', '곡선'].entries()) {
    const r = await mom[i]; rows.push(row(`S3 수평 운동량 (${nm} U_s = 30 m/s, 흡수층 없음, 1시간): |ΣU(t) − ΣU(0)|, |ΣV(t) − ΣV(0)| / Σ√(U² + V²)(0)`, '0', `${e(r.momU)}, ${e(r.momV)}`, '10⁻⁵ 이하', r.momU <= 1e-5 && r.momV <= 1e-5));
  }
  rows.push(row('S4 대칭 (기본 설정, 1시간): w(x, y)와 w(x, −y)의 차이 / 최대 w', '0', e(R.s30.sym), '1 % 이하', R.s30.sym <= 0.01));
  // S5~S7: CM1 비교
  const cmp = async (k, Us, curved) => {
    const nm = `${curved ? 'S6 CM1 비교 (곡선' : 'S5 CM1 비교 (직선'} U_s = ${Us} m/s)`, a = R[k].series; if (!ref[k]) { rows.push(row(nm, 'CM1 없음', '–', '–', false)); return; }
    const r = await ref[k], W = [three(a, 'wmax'), three(r, 'wmax')], Z = [three(a, 'zmax'), three(r, 'zmax')], P2 = [rainAt(a), rainAt(r)];
    const ok = within(rel(W[0], W[1]), 0.15) && within(rel(Z[0], Z[1]), 0.2) && Math.abs(P2[0] / P2[1] - 1) <= 0.25;
    rows.push(row(`${nm}: w_max [m/s], 중층 ζ [10⁻³ s⁻¹], 2시간 누적 강수 [Mt]`, `${list(W[1])}; ${list(Z[1].map(v => v * 1e3))}; ${P2[1].toFixed(2)}`,
      `${list(W[0])}; ${list(Z[0].map(v => v * 1e3))}; ${P2[0].toFixed(2)} (차이 ${list(rel(W[0], W[1]).map(v => v * 100))} %; ${list(rel(Z[0], Z[1]).map(v => v * 100))} %; ${pct(P2[0], P2[1])})`, '±15 %, ±20 %, ±25 %', ok));
    const keys = curved ? [['uhmax', 'UH₊'], ['scyc', 'UH_s₊'], ['uhmin', 'UH₋'], ['santi', 'UH_s₋']] : [['uhmax', 'UH₊'], ['scyc', 'UH_s₊']];
    for (const [key, sym] of keys) {
      const x = three(a, key), y = three(r, key), d = rel(x, y);
      rows.push(row(`${nm}: ${sym} [m²/s²]`, list(y, f0), `${list(x, f0)} (차이 ${list(d.map(v => v * 100))} %)`, Us >= 20 ? '±30 %' : '비교만', Us >= 20 ? within(d, 0.3) : null));
    }
    if (Us < 20) return;
    for (const [pos, sym] of curved ? [['cyc', '반시계'], ['anti', '시계']] : [['cyc', '반시계']]) {
      const q = where(a, r, `${pos}s`), last = o => o.at(-1)[pos].map(v => f0(v / 1000)).join(', ');
      rows.push(row(`${nm}: ${sym} 방향 폭풍의 위치 차이 (95~120분, 가장 강한 세포와 상대 모델의 가장 가까운 세포 사이 거리, 두 모델 모두 세포가 있는 시각의 평균) [km]; 2시간의 위치`, `CM1 (${last(r)})`, `${f1(q.d)} (${q.n}개 시각); (${last(a)})`, '10 km 이내, 4개 시각 이상', q.n >= 4 && q.d <= 10));
    }
  };
  for (const [k, Us] of [['s10', 10], ['s20', 20], ['s30', 30], ['s40', 40]]) await cmp(k, Us, false);
  await cmp('c30', 30, true);
  if (ref.s0) {
    const a = R.s0.series, r = await ref.s0, w = [avg(a, 'wmax', 30, 60), avg(r, 'wmax', 30, 60)], p = [rainAt(a), rainAt(r)];
    rows.push(row('S7 CM1 비교 (시어 없음): 30~60분의 w_max [m/s], 2시간 누적 강수 [Mt]', `${f1(w[1])}, ${p[1].toFixed(2)}`, `${f1(w[0])}, ${p[0].toFixed(2)} (차이 ${pct(w[0], w[1])}, ${pct(p[0], p[1])})`, '±15 %, ±25 %', Math.abs(w[0] / w[1] - 1) <= 0.15 && Math.abs(p[0] / p[1] - 1) <= 0.25));
  } else rows.push(row('S7 CM1 비교 (시어 없음)', 'CM1 없음', '–', '–', false));
  // S8~S10: 이 모델만
  const S = ['s0', 's10', 's20', 's30', 's40'], H = S.map(k => three(R[k].series, 'uhmax')), C = {}; for (const k in ref) C[k] = ref[k] && await ref[k];
  const rCorr = s => { const v = s.filter(o => o.t > 1800 && o.t <= 7200 && o.corr != null); return { m: v.reduce((a, o) => a + o.corr, 0) / v.length, n: v.length }; };
  const up = i => H.every((h, n) => !n || h[i] > H[n - 1][i]);
  rows.push(row('S8 (가) UH₊의 U_s 의존성 (직선 U_s = 0, 10, 20, 30, 40 m/s; 60~90분 / 90~120분) [m²/s²]', 'U_s와 함께 커짐', `${list(H.map(h => h[1]), f0)} / ${list(H.map(h => h[2]), f0)}`, '단조 증가', up(1) && up(2)));
  const r0 = H[0].map((v, i) => v / H[3][i]); rows.push(row('S8 (나) U_s = 0의 UH₊ ÷ U_s = 30 m/s의 UH₊ (세 기간)', C.s0 ? `CM1 ${list(three(C.s0, 'uhmax').map((v, i) => v / three(C.s30, 'uhmax')[i]), v => v.toFixed(2))}` : '–', list(r0, v => v.toFixed(2)), '모두 0.1 이하', r0.every(v => v <= 0.1)));
  const rr = rCorr(R.s30.series), rc = C.s30 && rCorr(C.s30);
  rows.push(row('S8 (다) 직선 U_s = 30 m/s의 r(t) 평균 (30~120분, 3~6 km, y < 0, w > 5 m/s)', rc ? `CM1 ${rc.m.toFixed(2)} (${rc.n}개 시각)` : '–', `${rr.m.toFixed(2)} (${rr.n}개 시각)`, '0.4 이상, 12개 시각 이상', rr.n >= 12 && rr.m >= 0.4));
  const z = R.s30.series.at(-1), sep = dist(z.cyc, z.anti), km = p => `(${p.map(v => f0(v / 1000))})`, zc = C.s30?.at(-1);
  rows.push(row('S9 폭풍 분리 (기본 설정, 2시간): UH_s₊, UH_s₋ [m²/s²], 반시계·시계 방향 폭풍의 위치 [km], 거리 [km]', zc ? `CM1 ${f0(zc.scyc)}, ${f0(zc.santi)}; ${km(zc.cyc)}, ${km(zc.anti)}; ${f1(dist(zc.cyc, zc.anti))}` : '–', `${f0(z.scyc)}, ${f0(z.santi)}; ${km(z.cyc)}, ${km(z.anti)}; ${f1(sep)}`,
    '|UH_s| ≥ 50, 반시계 y < 0, 시계 y > 0, 30 km 이상', z.scyc >= 50 && z.santi <= -50 && z.cyc[1] < 0 && z.anti[1] > 0 && sep >= 30));
  const c = R.c30.series, ratio = avg(c, 'scyc', 60, 120) / avg(c, 'santi', 60, 120, Math.abs);
  rows.push(row('S10 곡선 호도그래프 (U_s = 30 m/s, 60~120분): UH_s₊의 평균 ÷ |UH_s₋|의 평균', C.c30 ? `CM1 ${(avg(C.c30, 'scyc', 60, 120) / avg(C.c30, 'santi', 60, 120, Math.abs)).toFixed(2)}` : '–', ratio.toFixed(2), '1.3 이상', ratio >= 1.3));
  const a11 = await s11; rows.push(row('S11 수평 교차항 (파장 48Δx): 운동량 이류, D² (두 장), 수평 응력 발산의 차이 / 해석값 최댓값', '0', `${e(a11.adv)}, ${e(a11.d2s[0])}, ${e(a11.d2s[1])}, ${e(a11.str)}`, '1 % 이하', a11.adv <= 0.01 && a11.d2 <= 0.01 && a11.str <= 0.01));
  const all = [...Object.values(R), ...(await Promise.all(mom))].every(r => r.ok); rows.push(row('계산 상태 (값이 유한함, 확산 수 ≤ 1)', '정상', all ? '정상' : '이상', '정상', all));
  return rows;
};
