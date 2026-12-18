// 베타 표류 검증 표. 기준은 docs/specs/15-beta-drift.md (확정본)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, python, pyVersion } from './util.mjs';
const exec = promisify(execFile);
export const title = '태풍의 베타 표류';
export const note = '\n소용돌이 중심은 와도 최대 격자점에서 2r_m 안의 와도 무게중심(무게 max(ζ − ζ_max/2, 0))이다. 방향은 북쪽에서 시계 방향으로 잰 각이다. 독립 코드는 `verify/beta_drift.py`(NumPy, 한 층, 이류형 비선형 항)다.\n';
const run = a => memo('beta-run', { files: ['verify/beta_run.mjs'], args: a }, async () => JSON.parse((await exec(process.execPath, ['verify/beta_run.mjs', JSON.stringify(a)], { maxBuffer: 1 << 26 })).stdout));
const ref = (Vm, b, lat) => memo('beta-py', { files: ['verify/beta_drift.py'], args: [Vm, b, lat], env: pyVersion() }, async () => JSON.parse(await python(['verify/beta_drift.py', Vm, b, lat])));
const km = v => (v / 1000).toFixed(1), D = { Vm: 40, b: 1, lat: 20 };
const last = r => r.rows.at(-1), desc = r => `${km(last(r).dist)} km, ${last(r).heading.toFixed(0)}°`;
const gap = (a, b) => Math.hypot(last(a).dx - last(b).dx, last(a).dy - last(b).dy);
const f64 = s => new Float64Array(Uint8Array.from(Buffer.from(s, 'base64')).buffer);
const l2 = (a, b) => { const x = f64(a), y = f64(b); let d = 0, n = 0; for (let i = 0; i < x.length; i++) { d += (x[i] - y[i]) ** 2; n += y[i] ** 2; } return Math.sqrt(d / n); };
export default async () => {
  const rows = [];
  const fp = run({ what: 'run', p: D, o: { beta: 0 } }), fq = [D, { ...D, b: 0.75 }].map(p => run({ what: 'run', p, o: { beta: 0, shift: [0.3, 0.4] } })), cons = run({ what: 'conserve' });
  const lats = [10, 20, 35].map(lat => run({ what: 'run', p: { ...D, lat }, o: { field: lat !== 35 } })), bs = [0.75, 1, 1.25].map(b => run({ what: 'run', p: { ...D, b }, o: { field: b === 0.75 } }));
  const vms = [20, 50].map(Vm => run({ what: 'run', p: { ...D, Vm } }));
  const fine = [D, { ...D, b: 0.75 }].map(p => run({ what: 'run', p, o: { n: 512 } }));
  const bigP = [{ ...D, lat: 10, b: 0.75 }, { ...D, lat: 10 }, D], big = bigP.map(p => run({ what: 'run', p, o: { n: 512, Lx: 12.288e6 } }));
  const lb = run({ what: 'run', p: { ...D, lat: 10, b: 0.75 } }), ven = run({ what: 'vent', p: D, hours: 48 });
  const pys = [[40, 1, 20], [40, 1, 10], [40, 0.75, 20]].map(a => ref(...a));
  const F = await fp, Fq = await Promise.all(fq), all = [F, ...Fq];
  rows.push(row('B1 f평면 (β = 0, 격자점 중심, 72시간): 중심의 이동', '0', `${(last(F).dist / 1000).toExponential(1)} km`, '10⁻³ km 이하', last(F).dist <= 1));
  Fq.forEach((r, i) => rows.push(row(`B1b f평면 (β = 0, 격자점에서 (0.3Δ, 0.4Δ) 옮김, b = ${i ? '0.75' : '1.0'}, 72시간): t = 0 진단 중심에서의 이동`, '0', `${(last(r).dist / 1000).toFixed(3)} km`, '1 km 이하', last(r).dist <= 1000)));
  const C = await cons; all.push(C);
  rows.push(row('B2 보존 (초점성 없음, 24시간): 한 층 에너지, 엔스트로피의 상대 변화', '0, 0', `${C.E.toExponential(1)}, ${C.Z.toExponential(1)}`, '10⁻⁵, 10⁻³ 이하', C.E <= 1e-5 && C.Z <= 1e-3));
  const La = await Promise.all(lats), Bs = await Promise.all(bs); all.push(...La, ...Bs);
  // B3: 독립 코드와 24, 48, 72시간 위치, 72시간 와도장 비교
  const mine = [La[1], La[0], Bs[0]], names = ['기본 (V_m 40 m/s, b 1.0, 20°)', '위도 10°', 'b = 0.75'], P = await Promise.all(pys);
  mine.forEach((r, i) => {
    const errs = [24, 48, 72].map(h => Math.hypot(r.rows[h].dx - P[i].rows[h].dx, r.rows[h].dy - P[i].rows[h].dy)), e2 = l2(r.field, P[i].field);
    rows.push(row(`B3 독립 코드 비교 (${names[i]}): 24, 48, 72시간 중심 위치의 차이, 72시간 와도장의 상대 L2 차이`, `NumPy 72시간: ${km(Math.hypot(P[i].rows[72].dx, P[i].rows[72].dy))} km`, `${errs.map(e => (e / 1000).toExponential(1)).join(', ')} km, ${e2.toExponential(1)}`, '각각 0.01 km 이하, 10⁻⁸ 이하', errs.every(e => e <= 10) && e2 <= 1e-8));
  });
  const Vs = await Promise.all(vms); all.push(...Vs);
  const cases = [['기본', La[1]], ['위도 10°', La[0]], ['위도 35°', La[2]], ['b = 0.75', Bs[0]], ['b = 1.25', Bs[2]], ['V_m = 20 m/s', Vs[0]], ['V_m = 50 m/s', Vs[1]]];
  for (const [nm, r] of cases) { const h = last(r).heading; rows.push(row(`B4 표류 방향 (${nm}, 72시간)`, '북서쪽 사분면', desc(r), '270° < 방향 < 360°', last(r).dx < 0 && last(r).dy > 0)); }
  const dl = La.map(r => last(r).dist), db = Bs.map(r => last(r).dist);
  rows.push(row('B5 위도 의존성: 72시간 표류 거리 (10°, 20°, 35°)', '위도가 낮을수록 큼', dl.map(km).join(', ') + ' km', '단조 감소', dl[0] > dl[1] && dl[1] > dl[2]));
  rows.push(row('B6 바깥 바람 의존성: 72시간 표류 거리 (b = 0.75, 1.0, 1.25)', 'b가 작을수록 큼', db.map(km).join(', ') + ' km', '단조 감소', db[0] > db[1] && db[1] > db[2]));
  rows.push(row('B7 최대 풍속 (참고): V_m = 20, 40, 50 m/s의 72시간 표류', '기준 없음', [Vs[0], La[1], Vs[1]].map(desc).join(' / '), '기준 없음', null));
  const Fi = await Promise.all(fine); all.push(...Fi);
  [[La[1], Fi[0], '기본'], [Bs[0], Fi[1], 'b = 0.75']].forEach(([a, b, nm]) => rows.push(row(`B8 해상도 (참고, ${nm}): 512² (Δ = 12 km)의 72시간 표류`, `256²: ${desc(a)}`, `${desc(b)}, 변위 차이 ${km(gap(a, b))} km`, '기준 없음', null)));
  const Bg = await Promise.all(big), Lb = await lb; all.push(...Bg, Lb); const small = [Lb, La[0], La[1]];
  ['위도 10°, b = 0.75', '위도 10°, b = 1.0', '기본 (위도 20°, b = 1.0)'].forEach((nm, i) => rows.push(row(`B11 영역 크기 (참고, ${nm}): 12,288 km 영역 (512², Δ = 24 km)의 72시간 표류`, `6,144 km: ${desc(small[i])}`, `${desc(Bg[i])}, 변위 차이 ${km(gap(small[i], Bg[i]))} km`, '기준 없음', null)));
  rows.push(row('B11 영역 크기 (참고): 12,288 km 영역의 72시간 표류 거리 (위도 10°, 20°, b = 1.0)', `6,144 km: ${km(dl[0])}, ${km(dl[1])} km (차이 ${(100 * (dl[0] / dl[1] - 1)).toFixed(1)} %)`, `${km(last(Bg[1]).dist)}, ${km(last(Bg[2]).dist)} km (차이 ${(100 * (last(Bg[1]).dist / last(Bg[2]).dist - 1)).toFixed(1)} %)`, '기준 없음', null));
  const cfl = Math.max(...all.filter(r => r.cfl !== undefined).map(r => r.cfl));
  rows.push(row('B9 계산 상태: 값이 유한함, 솔버의 쿠랑 수', '정상', `${all.every(r => r.ok) ? '정상' : '이상'}, ${cfl.toFixed(2)}`, '정상, 1 이하', all.every(r => r.ok) && cfl <= 1));
  const sp = Math.max(...all.map(r => r.split));
  rows.push(row('B10 순압 유지: 모든 계산의 max|ψ₁ − ψ₂| / max|ψ₁|', '0', sp.toExponential(1), '10⁻¹² 이하', sp <= 1e-12));
  rows.push(row('처음 최대 풍속 (참고, V_m = 40 m/s인 경우)', '40 m/s', [La[1], Bs[0], Bs[2]].map(r => r.v0.toFixed(2)).join(', ') + ' m/s (b = 1.0, 0.75, 1.25)', '기준 없음', null));
  // B12 (참고): 탭 설명에 쓰는 기본 설정의 표류 수치. 방향은 북쪽에서 시계 방향
  const R0 = La[1].rows, V = await ven, hd = (x, y) => ((Math.atan2(x, y) * 180 / Math.PI) + 360) % 360, hs = h => Math.hypot(R0[h].dx - R0[h - 1].dx, R0[h].dy - R0[h - 1].dy) / 3600;
  const late = Array.from({ length: 24 }, (_, i) => hs(49 + i)), mx = (R0[48].dx - R0[42].dx) / 21600, my = (R0[48].dy - R0[42].dy) / 21600;
  rows.push(row('B12 기본 설정의 표류 (참고): 12시간의 1시간 표류 속도, 48시간 이동, 48~72시간 1시간 표류 속도의 범위, 48시간 β 자이어 바람(중심 300 km 평균)과 42~48시간 평균 표류, 48시간 β 자이어 극값의 위치(중심에서의 거리, 방위)', '기준 없음', `${hs(12).toFixed(2)} m/s; ${km(R0[48].dist)} km, ${R0[48].heading.toFixed(0)}°; ${Math.min(...late).toFixed(2)}~${Math.max(...late).toFixed(2)} m/s; 자이어 바람 ${Math.hypot(V.u, V.v).toFixed(2)} m/s, ${hd(V.u, V.v).toFixed(0)}°, 표류 ${Math.hypot(mx, my).toFixed(2)} m/s, ${hd(mx, my).toFixed(0)}°; 자이어 고기압성 극값 ${V.hi.r.toFixed(0)} km, ${V.hi.dir.toFixed(0)}°, 저기압성 극값 ${V.lo.r.toFixed(0)} km, ${V.lo.dir.toFixed(0)}°`, '기준 없음', null));
  return rows;
};
