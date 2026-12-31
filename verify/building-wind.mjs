// 빌딩풍 검증 표. 기준은 docs/specs/22-building-wind.md
import fs from 'node:fs';
import * as OF from './openfoam.mjs';
import { DIR, log } from '../scripts/cache.mjs';
import { NIT, T_MAIN, DT_MAP, tMain, adapter, mine, aux, spin, equilibrium, planes, foam, setFoam, main, keep, s0of, s0for } from './building-wind_jobs.mjs';
import { equilRows, gridRow, emptyRows } from './building-wind_eq.mjs';
import { row } from './util.mjs';
import * as P from '../web/sims/building-wind/physics.js';
import { LAYOUTS, OPEN } from '../web/sims/building-wind/model.js';
import { symmetric } from '../web/sims/building-wind/frame.js';
/** 공개한 단계의 배치만 검증한다 (계획 8절의 단계별 공개). 배치를 더 열면 그 배치의 B6, B9가 표에 들어온다 */
const open = p => LAYOUTS.slice(0, OPEN).some(([l]) => l === (p.layout ?? 'single'));
export const title = '빌딩풍';
export let note = '';
const dts = r => Math.abs(r.dt / P.DT - 1) > 1e-6 ? `, Δt = ${+r.dt.toFixed(4)} s` : '';
/**
 * B6 영역(−80 ≤ x ≤ 200 m, |y| ≤ 120 m, 평가 고도)의 값: 셀 중심 "x,y" → { R (풍속비 ⟨S⟩/S₀), u (평균 u / S₀), x, y }. 건물 안의 셀은 뺀다.
 * f: { x, y (셀 중심의 목록), spd, u } — 이 모델은 plane의 격자 꼴(x, y가 축), OpenFOAM은 점 목록
 */
const key = (x, y) => `${x.toFixed(2)},${y.toFixed(2)}`;
function field(f, s0, p) {
  const bx = p ? P.boxes(p) : [], out = new Map(), grid = f.spd.length !== f.x.length, n = grid ? f.x.length : 1;
  f.spd.forEach((sp, c) => {
    const x = grid ? f.x[c % n] : f.x[c], y = grid ? f.y[Math.floor(c / n)] : f.y[c];
    if (x < -80 || x > 200 || Math.abs(y) > 120 || bx.some(b => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && P.ZE < b.h)) return;
    out.set(key(x, y), { R: sp / s0, u: f.u[c] / s0, x, y });
  });
  return out;
}
const fieldOf = (r, p, s0) => field(r.plane, s0, p);
/** field()의 결과를 y와 −y에서 평균한 것 (풍향 0°, 대칭인 배치. 명세 22b) */
const mirrorField = f => new Map([...f].map(([k, v]) => { const w = f.get(key(v.x, -v.y)); if (!w) throw new Error(`칸 ${k}의 맞은편이 없다`); return [k, { ...v, R: 0.5 * (v.R + w.R), u: 0.5 * (v.u + w.u) }]; }));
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
/** 이번 표가 다시 쓴 계산 가운데 솔버 파일을 나누기 전의 코드로 구해 새 열쇠로 옮긴 것 (저장된 결과의 moved)의 설명 */
const moved = () => {
  const at = new Map(fs.readdirSync(DIR).filter(f => /^bw-.*\.json$/.test(f)).map(f => JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8'))).filter(c => c.moved).map(c => [c.made, c.moved.on])), a = log.used.filter(c => c.name.startsWith('bw-') && at.has(c.made)); if (!a.length) return '';
  return `\n다시 쓴 계산 가운데 ${a.length}건은 솔버 파일 gpu.js를 gpu.js와 shader.js로 나누기 전(커밋 0ff9513)의 코드로 구한 결과다. 나눈 코드(커밋 173ebb2)는 셰이더의 글자가 같고, 같은 그래픽카드에서 200단계 적분과 유입면 시간열(0°, 1,500 s)을 다시 계산해 모든 값이 같음을 확인한 뒤(${at.get(a[0].made).slice(0, 10)}) 옮겨 썼다.\n`;
};

export default async () => {
  const rows = [], gpuName = await adapter();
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
  // ── 지면 부근의 보조 응력 (명세 22b의 W2). W3는 아래의 B5, B11이다 (이 항을 켠 운용 설정으로 돈다)
  for (const [nm, a] of [['무작위 속도', aux({ kind: 'random' })], ['로그 분포, 풍향 0°', aux({ kind: 'log', dir: 0 })], ['로그 분포, 풍향 45°', aux({ kind: 'log', dir: 45 })]].map(([n, q]) => [n, keep(q)])) {
    const r = await a, ln = nm.startsWith('로그');
    rows.push(row(`W2 보조 응력의 가속도와 배정밀도로 따로 쓴 식의 차 / 최댓값 (${nm}); 기둥의 합 / 크기 합; 건물 위의 최댓값; 소산이 음수인 면의 수${ln ? '; g = 1인 기둥의 응력 / (C b u*²)와 1의 차' : ''}`, '0', `${e(r.err)}; ${e(r.mom)}; ${r.roof}; ${r.neg}${ln ? `; ${e(r.log)}` : ''}`, `10⁻⁵ 이하; 10⁻⁵ 이하; 0; 0${ln ? '; 10⁻⁵ 이하' : ''}`, r.err <= 1e-5 && r.mom <= 1e-5 && r.roof === 0 && r.neg === 0 && (!ln || r.log <= 1e-5)));
  }
  // ── 유입 (명세 22b의 W4~W6)
  { const a = keep(aux({ kind: 'inlet' })), b = keep(aux({ kind: 'mirror' })), c0 = [0, 45].map(dir => keep(aux({ kind: 'flux', dir }))), c1 = [0, 45].map(dir => keep(aux({ kind: 'slide', dir }))), r = await a, q = await b, fl = await Promise.all(c0), sl = await Promise.all(c1);
    rows.push(row('W4d 결합 계산의 세 부단계에서 유입면의 v, w의 이류 플럭스와 선행 영역의 것의 차 / 최댓값 (풍향 0°, 45°)', '0', fl.map(x => e(x.err)).join(', '), '0', fl.every(x => x.err === 0)));
    rows.push(row('W5b 옮김의 정의대로 이어서 x로 64 m 민 상태의 해와 민 해의 최대 차 / U_r (20단계, 압력 풀이 8회, 풍향 0°, 45°)', '0', sl.map(x => e(x.err)).join(', '), '10⁻⁴ 이하', sl.every(x => x.err <= 1e-4)));
    rows.push(row('W4 선행 영역이 유입면에 주는 값과 정확한 값의 차 / 진폭 (v, w가 x 방향 파장 64 m의 사인파)', '0', e(r.err), '10⁻³ 이하', r.err <= 1e-3));
    rows.push(row('W4b 옮김 ±L_y/3의 경계에서 이어지는 기운 파동에서 같은 차 / 진폭; W4c 무작위 속도에서 배정밀도로 따로 쓴 식과의 차 / 최댓값', '0; 0', `${e(r.shift)}; ${e(r.pick)}`, '10⁻³ 이하; 10⁻⁵ 이하', r.shift <= 1e-3 && r.pick <= 1e-5));
    rows.push(row('W5 음수 옮김: (45°, +L_y/3)의 해를 y로 뒤집은 것과 (−45°, −L_y/3)의 해의 최대 차 / U_r (20단계)', '0', e(q.err), '10⁻⁴ 이하', q.err <= 1e-4));
    const c = [[0, 1], [45, 1], [0, 1.5], [45, 1.5]].map(([dir, far]) => [P.mainGrid({ far }), dir]), n = c.map(([g, dir]) => P.laps(g, dir)), d = c.map(([g, dir]) => Math.min(...[1, 2].map(m => P.drift(g, dir, P.driverShift(g, dir), m))));
    rows.push(row('W6 줄무늬가 선행 영역에서 제자리로 돌아오는 바퀴 수 (0°, 45°, 1.5배 영역의 0°, 45°); 처음 두 바퀴 동안 바람에 수직인 어긋남의 최솟값 [m]', '–', `${n.join(', ')}; ${d.map(v => v.toFixed(0)).join(', ')}`, '3 이상; 150 이상', Math.min(...n) >= 3 && Math.min(...d) >= 150)); }
  // ── 선행 영역의 평형 (B3b, B3c)
  const sp = await spin(0), { z, zf } = sp, nz = z.length, Lz = zf[nz];
  // OpenFOAM 사례는 CPU로 오래 걸리므로(사례마다 몇 시간) 유입면이 준비되는 대로 걸어 두고, 그동안 GPU 계산을 한다. 결과는 B6에서 받는다
  const haveOF = await OF.have(), foams = new Map(), ofVer = haveOF ? await OF.version() : null; setFoam(ofVer);
  const OFC = [['기본 배치', 'base', {}, 0], ['단독, H 120 m', 'h120', { H: 120 }, 0], ['두 건물, S 16 m', 'two16', { layout: 'two', S: 16 }, 0], ['두 건물, S 24 m', 'two24', { layout: 'two', S: 24 }, 0], ['두 건물, S 64 m', 'two64', { layout: 'two', S: 64 }, 0],
    ['저층부 위 고층', 'podium', { layout: 'podium' }, 0], ['블록 배열', 'array', { layout: 'array' }, 0], ['기본 배치, 풍향 45°', 'base45', {}, 45]].filter(([, , p]) => open(p));
  const startOF = (s0, dir) => { if (!haveOF) return; const pl = keep(planes(s0, dir)); for (const [, id, p, d] of OFC) if (d === dir) foams.set(id, keep(pl.then(f => foam(id, p, dir, f)))); };
  startOF(sp, 0);
  const equil = async (sp, dir) => { const q = await equilibrium(sp, dir), s8 = await spin(dir, 1, 8), q8 = await equilibrium(s8, dir, 8); rows.push(...equilRows(sp, q, dir, 4), ...equilRows(s8, q8, dir, 8), gridRow(q8, q, dir)); return q; }; // 8 m는 격자 의존을 보는 데에만 쓴다 (명세 22b의 G1)
  const EQ = { 0: await equil(sp, 0) };
  // ── 압력 풀이 (B2b)와 발산 (B2)
  const pr = []; for (const grid of ['drv', 'drv45', 'base', 'two']) for (const rhs of ['smooth', 'op']) pr.push([grid, rhs, (grid === 'drv45' && rhs === 'op' ? spin(45) : Promise.resolve(sp)).then(q => mine({ kind: 'pr', grid, rhs, ...(rhs === 'op' ? { state: q.state, sha: q.sha } : {}) }))]);
  const names = { drv: '선행 영역', drv45: '선행 영역, 풍향 45°', base: '기본 배치', two: '두 건물 (H 120 m, W 72 m, S 16 m)' };
  for (const [grid, rhs, a] of pr) {
    const r = await a;
    rows.push(row(`B2b 압력 풀이의 수렴 (${names[grid]}, ${rhs === 'op' ? '운용 중의 우변' : '매끄러운 우변'}): 되풀이 5~15번째 잔차 감소 비의 기하평균 (잔차 ${e(r.r[5])} → ${e(r.r[15])}); 후방 오차`, '–', `${f3(r.rate)}; ${e(r.back)}`, '0.3 이하; 10⁻⁶ 이하', r.rate <= 0.3 && r.back <= 1e-6));
  }
  const b2 = [['기본 배치', {}], ['두 건물 (H 120 m, W 72 m, S 16 m)', { layout: 'two', H: 120, W: 72, S: 16 }]].map(([nm, p]) => [nm, mine({ kind: 'main', p, state: sp.state, sha: sp.sha, steps: 1000, every: 100, nit: NIT, limit: 9 })]);
  for (const [nm, a] of b2) { const r = await a; rows.push(row(`B2 투영 뒤의 발산 (${nm}, 난류 유입, 1,000단계): max|Σ A u|Δt/V (쿠랑 수 최대 ${f2(r.worst.cfl)})`, '0', e(r.worst.div), '10⁻⁴ 이하', r.worst.div <= 1e-4)); }
  // ── 건물이 없는 본 영역 (B4): 풍향 0°와 45°
  const sp45 = await spin(45); startOF(sp45, 45); EQ[45] = await equil(sp45, 45); // 풍향 45°의 선행 영역도 같은 기준으로 본다 (2026-12-22 덧붙임)
  const empty = [[0, keep(main(sp, { p: null, dir: 0 }))], [45, keep(main(sp45, { p: null, dir: 45 }))]], S0 = {}, SP = { 0: sp, 45: sp45 }; // S0[풍향]: 풍속비의 분모 (Δt = 0.1 s의 건물 없는 계산)
  const s0m = (dir, r) => s0for(SP[dir], r, S0[dir], { p: null, dir }); // 계산 r과 같은 Δt의 건물 없는 계산에서 구한 분모 (유입 바람의 시간열이 같다)
  for (const [dir, a] of empty) {
    S0[dir] = s0of(await a); rows.push(...emptyRows(await main(SP[dir], { p: null, dir, dt0: DT_MAP }), dir, tMain(dir), EQ[dir])); // B4는 화면에 싣는 계산과 같은 Δt로 본다 (명세 22b의 G2)
  }
  // ── 평균 시간 (B10): 기본 배치의 2,400 s 평균과 4,800 s 평균
  const base = keep(main(sp, { p: {}, dir: 0 }));
  {
    const r = await base, sb = await s0m(0, r), r2 = await main(sp, { p: {}, dir: 0, avg: 2 * T_MAIN }), c = compare(fieldOf(r, {}, sb), fieldOf(r2, {}, await s0m(0, r2)));
    if (sb !== S0[0]) rows.push(row(`풍속비의 분모 S₀ (풍향 0°): Δt = ${P.DT} s와 ${+r.dt.toFixed(4)} s로 적분한 건물 없는 계산 (선행 영역의 시간열이 달라 표본이 다르다)`, '–', `${f3(S0[0])}, ${f3(sb)} m/s (${p1(sb / S0[0] - 1)})`, '–', null));
    // 평균장의 y 대칭 (비교만): 표본 오차(B10)와 견주어 압력 풀이의 비대칭이 평균에 남는지 본다
    { const f = fieldOf(r, {}, sb); let s2 = 0, mx = 0, n = 0; for (const v of f.values()) { const w = f.get(key(v.x, -v.y)); if (!w) continue; const d = Math.abs(v.R - w.R); s2 += d * d; mx = Math.max(mx, d); n++; }
      rows.push(row(`기본 배치의 평균 풍속비 R(x, y)와 R(x, −y)의 차 (B6 영역 ${n}칸): 제곱평균제곱근; 최댓값`, '–', `${f3(Math.sqrt(s2 / n))}; ${f3(mx)}`, '–', null)); }
    // 표본의 재현성 (비교만, 명세 22b): 같은 상태에서 시작한 두 평균의 차로 그다음 T_MAIN 동안의 평균을 만들어, 겹치지 않는 구간끼리 견준다
    if (Math.abs(r2.dt / r.dt - 1) < 1e-6) {
      const lin = k => r2.plane[k].map((v, i) => 2 * v - r.plane[k][i]), next = { ...r.plane, spd: lin('spd'), u: lin('u'), v: lin('v') }, f1 = field(r.plane, sb, {}), f2nd = field(next, sb, {}), a = compare(f1, f2nd), b = compare(mirrorField(f1), mirrorField(f2nd));
      rows.push(row(`표본의 재현성: ${T_MAIN} s 평균과 겹치지 않는 다음 ${T_MAIN} s 평균의 풍속비 차 (기본 배치, B6 영역 ${a.n}칸, 같은 S₀): 제곱평균제곱근; 최댓값. 보통 평균 | 화면에 싣는 좌우 대칭 평균`, '–', `${f3(a.rms)}; ${f3(a.max)} | ${f3(b.rms)}; ${f3(b.max)}`, '–', null));
    }
    rows.push(row(`B10 평균 시간 2배 (${T_MAIN} s와 ${2 * T_MAIN} s, 기본 배치, B6 영역 ${c.n}칸${dts(r)}): 풍속비 차의 제곱평균제곱근; 최댓값`, '0', `${f3(c.rms)}; ${f3(c.max)}`, '0.03 이하; 0.15 이하', c.rms <= 0.03 && c.max <= 0.15));
  }
  // ── 격자 민감도 (B8): 모든 간격을 절반으로
  {
    // 두 계산 모두 1,200 s 평균. 분모는 두 격자 모두 원래 격자(4 m)의 건물 없는 계산이다 (명세 B8)
    const avg = P.T_AVG, r = await main(sp, { p: {}, dir: 0, avg }), fine = await main(sp, { p: {}, m: 2, dir: 0, avg }), se = s0of(await main(sp, { p: null, dir: 0, avg })), s = x => s0for(sp, x, se, { p: null, dir: 0, avg }), c = compare(fieldOf(r, {}, await s(r)), fieldOf(fine, {}, await s(fine)));
    rows.push(row(`B8 격자 민감도 (기본 배치, ${avg} s 평균, 간격 절반 ${fine.nx}×${fine.ny}×${fine.nz}칸, Δt = ${+fine.dt.toFixed(4)} s; B6 영역 ${c.n}칸): 적중률; 풍속비 최댓값 (4 m 격자 ${f2(c.ma)}, 2 m 격자 ${f2(c.mb)})의 차`, '1; 0', `${f3(c.hit)}; ${p1(c.peak)}`, '0.80 이상; ±10 %', c.hit >= 0.8 && Math.abs(c.peak) <= 0.1));
  }
  // ── 영역 민감도 (B9): 옆·위·하류 거리 1.5배. 선행 영역도 같은 단면으로 새로 평형까지 계산한다
  {
    const cases = [['두 건물 (H 120 m, W 72 m, S 16 m)', { layout: 'two', H: 120, W: 72, S: 16 }, 0], ['기본 배치', {}, 0], ['블록 배열 (W 56 m, S 40 m), 풍향 45°', { layout: 'array', W: 56, S: 40 }, 45]].filter(([, p]) => open(p)), dirs = [0, 45].filter(d => cases.some(q => q[2] === d));
    const big = Object.fromEntries(dirs.map(d => [d, keep(spin(d, 1.5))])), std = { 0: sp, 45: sp45 }, bigS0 = {};
    if (big[45]) { const q = await big[45]; rows.push(row(`1.5배 선행 영역의 고정된 x에서 고도 40 m 평균 풍속의 y 방향 편차 (풍향 45°, ${P.T_AVG} s 평균. x마다 구한 최댓값, 표준편차의 x 평균. 최댓값이 5 %를 넘으면 B9를 판정하기 전에 알린다)`, '0', q.yfix.map(p1).join(', '), '–', null)); }
    for (const dir of dirs) bigS0[dir] = s0of(await main(await big[dir], { p: null, dir, far: 1.5 })); // 큰 영역의 풍속비는 큰 영역의 건물 없는 계산으로 나눈다
    for (const [nm, p, dir] of cases) {
      const a = await (nm === '기본 배치' ? base : main(std[dir], { p, dir })), b = await main(await big[dir], { p, dir, far: 1.5 }), c = compare(fieldOf(a, p, await s0m(dir, a)), fieldOf(b, p, await s0for(await big[dir], b, bigS0[dir], { p: null, dir, far: 1.5 })));
      rows.push(row(`B9 영역 민감도 (${nm}${dts(a)}; 큰 영역 ${b.nx}×${b.ny}×${b.nz}칸${dts(b)}): 풍속비 최댓값 (${f2(c.ma)}, 큰 영역 ${f2(c.mb)})의 차; 적중률`, '0; 1', `${p1(c.peak)}; ${f3(c.hit)}`, '±5 %; 0.90 이상', Math.abs(c.peak) <= 0.05 && c.hit >= 0.9));
    }
  }
  const at = rows.length; // B6의 행이 들어갈 자리
  // ── 풍동 실험 (B7): AIJ Case A. 측정 자료는 저장소에 넣지 않는다 (verify/aij_extract.py로 만든 JSON을 읽는다)
  const AIJ = process.env.BW_AIJ || 'tmp/bw-lit/aij/caseA.json';
  if (fs.existsSync(AIJ)) {
    const A = JSON.parse(fs.readFileSync(AIJ, 'utf8')), b = P.D, lin = (arr, zq) => { const k = z.findIndex(x => x > zq), w = (zq - z[k - 1]) / (z[k] - z[k - 1]); return arr[k - 1] * (1 - w) + arr[k] * w; };
    // 속도 척도: 측정 분포에 일정한 수 c를 곱해 z = 2b의 풍속을 선행 영역과 같게 한다 (M은 비이므로 c에 무관). 변동의 배수 s: z = 2b에서 σ_u/U = 0.180
    const i2 = A.inflow.zb.findIndex(x => Math.abs(x - 2) < 1e-9), Ud = lin(sp.Us, 2 * b), c = Ud / A.inflow.U[i2], s = 0.180 * Ud / lin(sp.su, 2 * b);
    const q = { dir: 0, avg: P.T_AVG, up: 16, z0g: +(5.3e-5 * b).toFixed(5), mix: { z: A.inflow.zb.map(x => x * b), U: A.inflow.U.map(u => +(u * c).toFixed(4)), s: +s.toFixed(4) }, level: 0.125 * b };
    const full = await main(sp, { p: {}, ...q }), emp = await main(sp, { p: null, ...q, ...(full.dt > 0.99 * P.DT ? {} : { dt0: full.dt }) }); // 건물 없는 계산도 같은 Δt로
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
    // 코드의 대칭은 압력 풀이를 충분히 수렴시켜(되풀이 8번) 본다. 운용 설정(2번)의 값은 비교로만 적는다 (명세 B5, 검토 기록 6절)
    const r = await mine({ kind: 'sym', steps: 300, nit: 8 }), o = await mine({ kind: 'sym', steps: 300, nit: NIT });
    rows.push(row('B5 거울 대칭 (단독 건물, 난류 없는 유입, 300단계, 압력 되풀이 8번): max(|Δu|, |Δv|, |Δw|) / U_r', '0', `${e(r.du)}, ${e(r.dv)}, ${e(r.dw)}`, '10⁻⁴ 이하', Math.max(r.du, r.dv, r.dw) <= 1e-4));
    rows.push(row(`B5 같은 시험을 운용 설정(압력 되풀이 ${NIT}번)으로: 남은 압력 오차의 비대칭이 건물 모서리 전단층의 불안정으로 자란다`, '–', `${e(o.du)}, ${e(o.dv)}, ${e(o.dw)}`, '–', null));
    const a = await mine({ kind: 'scale', a: 0.5, b: 2, steps: 200, state: sp.state, sha: sp.sha, nit: NIT }), b = await mine({ kind: 'scale', a: 1, b: 3, steps: 50, state: sp.state, sha: sp.sha, nit: NIT });
    rows.push(row('B11 기준 풍속 불변 (가) u*₀ = 0.25, 1.0 m/s, 200단계: max|4u₁ − u₂| / max|u₂|', '0', e(a.err), '10⁻⁵ 이하', a.err <= 1e-5));
    rows.push(row('B11 기준 풍속 불변 (나) u*₀ = 0.5, 1.5 m/s, 50단계: max|3u₁ − u₂| / max|u₂|', '0', e(b.err), '10⁻⁴ 이하', b.err <= 1e-4));
  }
  { const all = rows.splice(at), mine6 = [];
  // ── OpenFOAM과 비교 (B6): 사례마다 몇 시간이 걸리므로 다른 계산을 모두 끝낸 뒤에 받아, 표의 제자리(B5 다음)에 끼운다
  if (haveOF) {
    const std = { 0: sp, 45: sp45 }, gaps = [], SO = {}; for (const dir of [0, 45]) SO[dir] = s0of(await main(std[dir], { p: null, dir, avg: P.T_AVG })); // OpenFOAM의 유입과 같은 1,200 s, Δt = 0.1 s의 분모
    const jobs = OFC.map(([nm, id, p, dir]) => [nm, id, p, dir, keep(id === 'base' ? base : main(std[dir], { p, dir })), foams.get(id)]);
    for (const [nm, id, p, dir, ma, fa] of jobs) {
      const r = await ma, o = await fa, a = fieldOf(r, p, await s0m(dir, r)), b = field(o, SO[dir], p), c = compare(a, b); // OpenFOAM의 유입은 Δt = 0.1 s 선행 영역의 면이므로 분모도 그 계산의 S₀ (1,200 s 평균)
      mine6.push(row(`B6 OpenFOAM ${o.version}과 비교 (${nm}${dts(r)}; OpenFOAM ${o.cells.toLocaleString('en-US')}칸, 표본 ${o.n}개; B6 영역 ${c.n}칸): 적중률; 풍속비 최댓값 (이 모델 ${f2(c.ma)}, OpenFOAM ${f2(c.mb)})의 차`, '1; 0', `${f3(c.hit)}; ${p1(c.peak)}`, '0.80 이상; ±10 %', c.hit >= 0.8 && Math.abs(c.peak) <= 0.1));
      if (dir === 0 && symmetric(P.boxes(p))) { const q = compare(mirrorField(a), mirrorField(b)); mine6.push(row(`B6과 같은 비교를 화면에 싣는 좌우 대칭 평균으로 (${nm}; 두 모델 모두 대칭 평균): 적중률; 풍속비 최댓값 (이 모델 ${f2(q.ma)}, OpenFOAM ${f2(q.mb)})의 차`, '1; 0', `${f3(q.hit)}; ${p1(q.peak)}`, '–', null)); }
      if (dir === 0 && (p.layout ?? 'single') === 'single') { const la = wake(a), lb = wake(b); mine6.push(row(`B6 후류 길이 L_r (${nm}): 이 모델 / OpenFOAM − 1 (${la.toFixed(1)} m, ${lb.toFixed(1)} m)`, '0', p1(la / lb - 1), '±25 %', Math.abs(la / lb - 1) <= 0.25)); }
      if (p.layout === 'two') gaps.push([p.S, gap(a), gap(b)]);
    }
    if (gaps.length > 1) {
    const ord = q => [...gaps].sort((x, y) => x[q] - y[q]).map(x => x[0]).join(' < ');
    mine6.push(row(`B6 두 건물 통로 중심의 풍속비 (S = ${gaps.map(g => g[0]).join(', ')} m): 이 모델 ${gaps.map(g => f2(g[1])).join(', ')}; OpenFOAM ${gaps.map(g => f2(g[2])).join(', ')}. 풍속비가 커지는 S의 순서`, ord(2), ord(1), '같은 순서', ord(1) === ord(2)));
    }
  } else mine6.push(row('B6 OpenFOAM과 비교', '–', 'OpenFOAM을 찾지 못함', '–', false));
    rows.push(...mine6, ...all); }
  note += moved();
  return rows;
};
