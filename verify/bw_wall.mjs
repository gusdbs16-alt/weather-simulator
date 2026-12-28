// 명세 22b의 관문 계산 (서버 GPU). 사용: node verify/bw_wall.mjs gates | s0 | cal <꼴:C:ζ_m:Δx,…>
// gates (G1, G2)는 검증 표와 같은 계산이며 끝난 토막은 tmp/verify-cache/의 것을 다시 쓴다. cal은 계수 정하기(2026-12-27에 끝남)로 tmp/cal/에 있으면 다시 하지 않는다
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { log } from '../scripts/cache.mjs';
import * as OF from './openfoam.mjs';
import * as P from '../web/sims/building-wind/physics.js';
import { adapter, spin, equilibrium, main, s0of, tMain, DT_MAP, planes, foam, setFoam } from './building-wind_jobs.mjs';
import { equilRows, gridRow, emptyRows } from './building-wind_eq.mjs';
const [, , what, list = ''] = process.argv, D = 'tmp/cal/', ST = '../wt-bw/tmp/verify-cache/bw-state-', sub = q => JSON.parse(execFileSync(process.execPath, ['verify/building-wind_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }));
const once = (name, q) => { const f = `${D}${name}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f)).out; const t = Date.now(), out = sub(q); fs.writeFileSync(f, JSON.stringify({ q, sec: Math.round((Date.now() - t) / 1000), out })); console.log(new Date().toISOString(), name, Math.round((Date.now() - t) / 1000), 's'); return out; };
const say = m => console.log(new Date().toISOString(), m, `(새로 계산 ${log.made.length}건, 다시 씀 ${log.used.length}건)`);
const show = rows => { for (const r of rows) console.log(r.pass === null ? '비교' : r.pass ? '통과' : '미달', '|', r.name, '|', r.got, '|', r.tol); };
if (what === 'cal') for (const x of list.split(',')) {
  const [form, C, zm, ddx] = x.split(':'), n = x.replaceAll(':', '_'), q = { kind: 'spin', dir: 0, nit: 2, sgs: { nw: { form, C: +C, zm: +zm } }, ddx: +ddx };
  once(n + '-1', { ...q, from: `${ST}0${ddx === '4' ? '-ddx4' : ''}.bin`, T: 6000, avg: 3000, end: `${D}${n}.bin` }); once(n + '-2', { ...q, from: `${D}${n}.bin`, T: 0, avg: 3000 });
}
if (what === 'gates') { // 명세 22b '판정의 순서' 1~3. 멈출 미달이 있으면 거기서 끝낸다
  console.log('GPU', await adapter()); const eq = {}, rows = [], put = (r, stop = true) => { rows.push(...r); show(r); fs.writeFileSync('tmp/gates.json', JSON.stringify(rows, null, 1)); return stop && r.some(x => x.pass === false && !known.some(([k, ok]) => k.test(x.name) && ok(x.got)) && !(/^G1c 분해된 응력.*z = Δx/.test(x.name) && +x.got >= 0.5)); };
  const halt = m => { console.log('멈춤:', m); process.exit(3); };
  // 2026-12-28 사용자 결정 (명세 22b): 선행 4 m의 이 세 미달은 미달로 적되 멈추지 않는다
  // 45°의 둘은 유입을 고친 뒤 값이 옛 값(φ* 0.88~1.46, 분해된 몫 0.498)보다 뚜렷이 나쁘지 않을 때만이다 (명세 22b '유입의 결함')
  const ph = got => { const [lo, hi] = got.split('~').map(parseFloat); return lo >= 0.7 && hi <= 1.49 && !got.includes('단조 아님'); };
  const known = [[/^B3c 고도 40 m .*풍향 0°, 선행 Δx 4 m/, () => true], [/^G1c 무차원 전단.*풍향 45°, 선행 Δx 4 m/, ph], [/^G1c 분해된 응력.*풍향 45°, 선행 Δx 4 m, z = Δx/, got => +got >= 0.493]];
  // 다음 시간대로 미룬다: 남은 시간(GATE_END, 유닉스 초)이 나눌 수 없는 본 영역 계산보다 짧으면 시작하지 않는다. 필요한 시간은 2026-12-28의 실측 70.2 ms/단계에 5 %를 더한 값 (비슷한 다른 저장본이 있어 바로 끝날 때에도 미룰 수 있다)
  const room = dir => { const need = (P.T_ADJ + tMain(dir)) / DT_MAP * 0.0702 * 1.05, left = +(process.env.GATE_END || Infinity) - Date.now() / 1000; if (left < need) { console.log(`미룸: 본 영역 ${dir}°에 ${Math.round(need)} s가 필요한데 ${Math.round(left)} s가 남음`); process.exit(4); } };
  const g1 = async ddx => { let bad = false; for (const dir of [0, 45]) { const sp = await spin(dir, 1, ddx); say(`평형 ${dir}° ${ddx} m`); const q = eq[`${dir}-${ddx}`] = await equilibrium(sp, dir, ddx); say(`평균 ${dir}° ${ddx} m`); bad = put(equilRows(sp, q, dir, ddx)) || bad; if (dir === 45 && q.yfixes?.every(v => v[0] > 0.05)) halt(`선행 ${ddx} m 45°에 고정된 줄무늬가 남음`); } return bad; };
  if (await g1(4)) halt('선행 4 m의 G1 미달');
  let bad = false; for (const dir of [45, 0]) { const sp = await spin(dir); room(dir); const r = await main(sp, { p: null, dir, dt0: DT_MAP }); say(`본 영역 ${dir}°, S₀ ${s0of(r).toFixed(3)} m/s, ${r.ms.toFixed(1)} ms/단계`); if (put(emptyRows(r, dir, tMain(dir), eq[`${dir}-4`]))) halt(`G2 미달 (${dir}°)`); } // 45°를 먼저 (명세 22b '유입의 결함')
  bad = await g1(8); if (put([0, 45].map(dir => gridRow(eq[`${dir}-8`], eq[`${dir}-4`], dir))) || bad) halt('선행 8 m의 G1 또는 G1b 미달');
  console.log('G1, G2를 모두 지남');
}
if (what === 's0') { // 명세 22b '판정의 순서' 4: 건물 없는 계산에서 OpenFOAM과 이 모델의 평가 고도 풍속의 비. 둘 다 B6 영역의 수평 평균, 1,200 s, 같은 유입(Δt 0.1 s)
  await adapter(); setFoam(await OF.version()); const inB6 = (x, y) => x >= -80 && x <= 200 && Math.abs(y) <= 120, rows = [];
  for (const dir of [0, 45]) {
    const sp = await spin(dir), pl = await planes(sp, dir), job = foam('null', null, dir, pl); job.catch(() => {});
    const r = await main(sp, { p: null, dir, avg: P.T_AVG }), n = r.plane.x.length, bin = a => a.map(([s, m]) => s / m), add = (a, x, v) => { const q = a[Math.min(3, Math.floor((x + 80) / 70))]; q[0] += v; q[1]++; }, A = [0, 1, 2, 3].map(() => [0, 0]), B = [0, 1, 2, 3].map(() => [0, 0]);
    r.plane.spd.forEach((v, c) => { const x = r.plane.x[c % n], y = r.plane.y[Math.floor(c / n)]; if (inB6(x, y)) add(A, x, v); }); say(`이 모델 ${dir}°`);
    const o = await job; o.spd.forEach((v, c) => { if (inB6(o.x[c], o.y[c])) add(B, o.x[c], v); }); say(`OpenFOAM ${dir}°`);
    const all = a => a.reduce((t, q) => t + q[0], 0) / a.reduce((t, q) => t + q[1], 0), q = all(B) / all(A), at = a => o.prof.z.map(z => a(r.zc.findIndex(v => Math.abs(v - z) < 0.01)));
    // x = 0의 연직 분포 (평균 바람의 크기, 난류강도 σ/U): 건물에 부딪는 바람이 두 모델에서 같은가
    const U = at(k => Math.hypot(r.ymean.u[r.ix + r.nx * k], r.ymean.v[r.ix + r.nx * k])), Uo = o.prof.z.map((_, i) => Math.hypot(o.prof.U[i], o.prof.V[i])), dU = U.map((v, i) => Uo[i] / v - 1), m = dU.reduce((b, v, i) => Math.abs(v) > Math.abs(dU[b]) ? i : b, 0), I = f => ['su', 'sw'].map(k => f(k));
    rows.push({ dir, ratio: q, ours: all(A), of: all(B), s0: s0of(r), byX: bin(B).map((v, i) => v / bin(A)[i]), z: o.prof.z, U, Uo, I: I(k => at(j => r.x0[k][j]).map((v, i) => v / U[i])), Io: I(k => o.prof[k].map((v, i) => v / Uo[i])) }); fs.writeFileSync('tmp/s0.json', JSON.stringify(rows, null, 1));
    console.log(Math.abs(q - 1) <= 0.05 && Math.abs(dU[m]) <= 0.05 ? '5 % 안' : '5 % 넘음: G3 전에 사용자에게 묻는다', `| ${dir}° 평가 고도 OpenFOAM ${all(B).toFixed(3)} / 이 모델 ${all(A).toFixed(3)} m/s = ${q.toFixed(3)} | x 네 구간(−80~200 m) ${rows.at(-1).byX.map(v => v.toFixed(3)).join(', ')} | x = 0, z ≤ 60 m의 풍속 차 최대 ${(100 * dU[m]).toFixed(1)} % (${o.prof.z[m].toFixed(1)} m)`);
  }
}
