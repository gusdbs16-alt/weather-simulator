// 준2년 진동 검증 표. 기준은 docs/specs/18-qbo.md
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, python, pyVersion } from './util.mjs';
import { A0, N, ALPHA, KW, NU, YEAR, MONTH } from '../web/sims/qbo/physics.js';
const exec = promisify(execFile);
export const title = '준2년 진동';
export const note = '\n서풍(동풍) 시작: ū가 −2 m/s 이하에서 +2 m/s 이상으로(그 반대로) 바뀐 구간에서 ū = 0을 지난 마지막 시각. 주기는 25 km의 연속한 서풍 시작 간격이다. 독립 정상해는 `verify/qbo.py`(SciPy)다.\n';
const run = o => memo('qbo-run', { files: ['verify/qbo_run.mjs'], args: o }, async () => JSON.parse((await exec(process.execPath, ['verify/qbo_run.mjs', JSON.stringify(o)], { maxBuffer: 1 << 26 })).stdout));
const ref = (A, c, zc) => memo('qbo-py', { files: ['verify/qbo.py'], args: [A, c, zc.length], env: pyVersion() }, async () => JSON.parse(await python(['verify/qbo.py', JSON.stringify({ A, c, zc })])));
const W = { years: 120, skip: 100 }; // Q3 구간: 처음 100년을 버리고 20년
const mo = t => t / MONTH;

/** 25 km 서풍 시작으로 구한 주기 [s]와 각 주기 */
function period(r) {
  if (r.blowup) return { P: NaN, all: [] };
  const w = r.onsets.find(q => q.z === 25).W, all = w.slice(1).map((t, i) => t - w[i]);
  return { P: all.length ? all.reduce((a, b) => a + b, 0) / all.length : NaN, all };
}
/** Q4: [T₀ + P/2, T₁ − P/2] 안의 25 km 시작마다 22~28 km 짝이 위에서 아래로 엄밀히 늦어지는지 */
function descent(r, P) {
  const lv = [28, 27, 26, 25, 24, 23, 22], res = { ok: true, n: 0, rate: [] };
  for (const kind of ['W', 'E']) {
    const at = z => r.onsets.find(q => q.z === z)[kind];
    for (const t25 of at(25)) {
      if (t25 < r.T0 + P / 2 || t25 > r.T1 - P / 2) continue;
      const ts = lv.map(z => { const c = at(z).filter(t => Math.abs(t - t25) <= P / 2); return c.length ? c.reduce((a, t) => Math.abs(t - t25) < Math.abs(a - t25) ? t : a) : NaN; });
      res.n++;
      const mono = ts.every((t, i) => Number.isFinite(t) && (i === 0 || t > ts[i - 1]));
      if (!mono || !(ts[6] - ts[0] < P / 2)) res.ok = false;
      if (Number.isFinite(ts[0]) && Number.isFinite(ts[6])) res.rate.push(6 / mo(ts[6] - ts[0]));
    }
  }
  return res;
}
const near = (a, b) => Math.abs(a / b - 1);

export default async () => {
  const rows = [], D = KW * 30 * 30 / (N * ALPHA), Amu = NU * 30 / D; // μ = AD/(νc) = 1
  const base = run({ ...W, half: true }), bud = run({ years: 20 }), sym = run({ years: 20, pair: true });
  const st = run({ west: false, A: Amu, years: 150, steady: true });
  const fine = run({ ...W, dz: 25 }), half = run({ ...W, dt: 1800 });
  const ext = [20, 35].map(c => ({ c, b: run({ ...W, A: 2 * A0, c }), z: run({ ...W, A: 2 * A0, c, dz: 25 }), t: run({ ...W, A: 2 * A0, c, dt: 1800 }) }));
  const As = [0.5, 0.75, 1.5, 2].map(f => ({ f, r: run({ ...W, A: f * A0 }) }));
  const scr = [{}, { A: 0.5 * A0 }, { A: 2 * A0 }, { c: 35 }, { west: false }].map(q => ({ q, r: run({ years: 20, ...q }) })); // 화면과 같은 처음 20년
  const top = [30, 35].map(c => ({ c, r: run({ years: 220, skip: 200, c, ztop: 28e3 }), b: c === 30 ? base : run({ ...W, c }) }));
  const all = [];

  const B = await bud; all.push(B);
  rows.push(row('Q1 운동량 수지 (기본 설정, 20년): |Mᴺ − M⁰ − ΣBⁿ| / (Δt Σ(|F₁(0)| + |F₂(0)|))의 최대', '0', B.budget.toExponential(2), '10⁻¹⁰ 이하', B.budget <= 1e-10));

  const S = await st; all.push(S);
  const R = await ref(Amu, 30, S.steady.zc); let e = 0, n = 0; S.steady.u.forEach((v, k) => { e += (v - R.u[k]) ** 2; n += R.u[k] ** 2; });
  const l2 = Math.sqrt(e / n), td = 4 * 18e3 ** 2 / (Math.PI ** 2 * NU), rel = S.steady.dudt * td / S.steady.umax;
  rows.push(row(`Q2 파 하나의 정상 상태 (서진파 끔, c = 30 m/s, μ = 1, A = ${(Amu * 1e3).toFixed(3)}×10⁻³ m²/s², 150년): 정상해에 대한 상대 L2 오차, 끝의 max|∂ū/∂t|·τ_d/max|ū|`, `SciPy 사격법 (ū_top ${R.u.at(-1).toFixed(2)} m/s, 첫째 적분 확인 ${R.check.toExponential(1)})`, `${(l2 * 100).toFixed(3)} %, ${rel.toExponential(1)}`, '1 % 이하, 10⁻³ 이하', l2 <= 0.01 && rel <= 1e-3));

  const Bs = await base; all.push(Bs); const p = period(Bs), dev = p.all.map(x => near(x, p.P)), [lo, hi] = Bs.ext;
  const q3 = p.all.length >= 3 && Math.max(...dev) <= 0.02 && hi >= 5 && lo <= -5;
  rows.push(row('Q3 진동의 규칙성 (기본 설정, 100년을 버린 뒤 20년): 25 km 최대·최소 바람, 주기 수, 평균 주기, 평균과의 최대 차', '±5 m/s 이상, 3개 이상, 2 % 이하', `${hi.toFixed(1)}, ${lo.toFixed(1)} m/s, ${p.all.length}개, ${mo(p.P).toFixed(2)}개월, ${dev.length ? (Math.max(...dev) * 100).toFixed(3) : '-'} %`, '같음', q3));
  const d = descent(Bs, p.P);
  rows.push(row('Q4 시어층의 하강 (Q3 구간): 22~28 km에서 시작 시각이 위에서 아래로 엄밀히 늦어지고 t(22) − t(28) < P/2', '모든 짝에서 성립', `${d.n}개 중 ${d.ok ? '모두 성립' : '성립하지 않는 짝 있음'}`, '모두 성립', d.ok && d.n > 0));

  const Fz = await fine, Ht = await half; all.push(Fz, Ht);
  const pz = period(Fz).P, pt = period(Ht).P, ex = r => r.ext;
  const q5a = near(pz, p.P) <= 0.02 && Math.abs(ex(Fz)[0] - lo) <= 1 && Math.abs(ex(Fz)[1] - hi) <= 1, q5b = near(pt, p.P) <= 0.02 && Math.abs(ex(Ht)[0] - lo) <= 1 && Math.abs(ex(Ht)[1] - hi) <= 1;
  rows.push(row('Q5 (가) Δz = 25 m: 평균 주기, 25 km 최대·최소 바람', `${mo(p.P).toFixed(2)}개월, ${hi.toFixed(2)}, ${lo.toFixed(2)} m/s`, `${mo(pz).toFixed(2)}개월 (${(near(pz, p.P) * 100).toFixed(2)} %), ${ex(Fz)[1].toFixed(2)}, ${ex(Fz)[0].toFixed(2)} m/s`, '2 % 이하, 1 m/s 이하', q5a));
  rows.push(row('Q5 (나) Δt = 1,800 s: 평균 주기, 25 km 최대·최소 바람', `${mo(p.P).toFixed(2)}개월, ${hi.toFixed(2)}, ${lo.toFixed(2)} m/s`, `${mo(pt).toFixed(2)}개월 (${(near(pt, p.P) * 100).toFixed(2)} %), ${ex(Ht)[1].toFixed(2)}, ${ex(Ht)[0].toFixed(2)} m/s`, '2 % 이하, 1 m/s 이하', q5b));
  for (const x of ext) {
    const [b, z, t] = await Promise.all([x.b, x.z, x.t]); all.push(b, z, t);
    const P0 = period(b).P, Pz = period(z).P, Pt = period(t).P, ok = near(Pz, P0) <= 0.02 && near(Pt, P0) <= 0.02;
    rows.push(row(`Q5 (다)(라) A = 2배, c = ${x.c} m/s: Δz = 25 m, Δt = 1,800 s의 평균 주기`, `${mo(P0).toFixed(2)}개월`, `${mo(Pz).toFixed(2)}개월 (${(near(Pz, P0) * 100).toFixed(2)} %), ${mo(Pt).toFixed(2)}개월 (${(near(Pt, P0) * 100).toFixed(2)} %)`, '각각 2 % 이하', ok));
  }

  const Y = await sym; all.push(Y);
  rows.push(row('Q6 대칭 (기본 설정, 처음 섭동의 부호만 바꾼 두 계산, 20년): max|ū(+) + ū(−)| / max|ū|', '0', Y.sym.toExponential(2), '10⁻¹² 이하', Y.sym <= 1e-12));

  const AR = await Promise.all(As.map(q => q.r)); all.push(...AR);
  const lst = [[0.5, AR[0]], [0.75, AR[1]], [1, Bs], [1.5, AR[2]], [2, AR[3]]].map(([f, r]) => { const q = period(r).P; return `${f}배: ${Number.isFinite(q) ? mo(q).toFixed(1) + '개월' : '없음'} (${r.ext[1].toFixed(1)}/${r.ext[0].toFixed(1)} m/s)`; });
  rows.push(row('Q7 강제 세기와 주기 (참고, Q3 구간): A의 배수별 평균 주기 (25 km 최대/최소 바람)', '기준 없음', lst.join(', '), '기준 없음', null));
  const rate = d.rate.length ? d.rate.reduce((a, b) => a + b, 0) / d.rate.length : NaN;
  rows.push(row('Q8 관측과 비교 (참고): 주기, 25 km 최대·최소 바람, 22~28 km 시어층 하강 속도', '관측으로 알려진 값: 약 28개월, 약 1 km/월 (Baldwin et al. 2001, 원문 미확인)', `${mo(p.P).toFixed(1)}개월 (A를 이 값에 맞추어 고름), ${hi.toFixed(1)}, ${lo.toFixed(1)} m/s, ${rate.toFixed(2)} km/월`, '기준 없음', null));

  const T = await Promise.all(top.map(async q => ({ c: q.c, r: await q.r, b: await q.b }))); T.forEach(q => all.push(q.r, q.b));
  rows.push(row('Q10 맨 위 고도 (참고): z_top = 18 km와 28 km의 평균 주기, 25 km 최대·최소 바람, 맨 위로 나가는 비율', '기준 없음', T.map(q => `c = ${q.c} m/s: ${mo(period(q.b).P).toFixed(1)} → ${mo(period(q.r).P).toFixed(1)}개월, ${q.b.ext[1].toFixed(1)}/${q.b.ext[0].toFixed(1)} → ${q.r.ext[1].toFixed(1)}/${q.r.ext[0].toFixed(1)} m/s, ${(q.b.leak * 100).toFixed(1)} → ${(q.r.leak * 100).toFixed(1)} %`).join('; '), '기준 없음', null));
  rows.push(row('Q11 반주기 대칭 (참고, Q3 구간): ū(t + P/2) + ū(t)의 상대 L2', '기준 없음', Number.isFinite(Bs.half) ? Bs.half.toExponential(2) : '-', '기준 없음', null));

  const SC = await Promise.all(scr.map(x => x.r)); all.push(...SC);
  const nm = ['기본 설정', 'A 0.5배', 'A 2배', 'c = 35 m/s', '서진파 끔'], yr = t => (t / YEAR).toFixed(1);
  rows.push(row('화면 구간 (참고, 처음 상태에서 20년, 25 km): 첫 서풍 시작, 20년 안의 마지막 시작 간격, 10~20년의 최대·최소 바람, 20년의 바람', '기준 없음', SC.map((r, i) => { const W = r.onsets[3].W; return `${nm[i]}: ${W.length ? yr(W[0]) + '년' : '없음'}, ${W.length > 1 ? mo(W.at(-1) - W.at(-2)).toFixed(1) + '개월' : '-'}, ${r.late[1].toFixed(1)}/${r.late[0].toFixed(1)} m/s, ${r.u25.toFixed(1)} m/s`; }).join('; '), '기준 없음', null));

  const ok = all.every(r => r && !r.blowup);
  rows.push(row('Q9 계산 상태: 모든 계산의 값이 유한함', '정상', ok ? '정상' : '발산 있음', '정상', ok));
  return rows;
};
