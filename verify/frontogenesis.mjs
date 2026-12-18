// 전선 형성 검증 표. 기준은 docs/specs/16-frontogenesis.md
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, python, pyVersion } from './util.mjs';
import { slope, RLIM } from '../tests/frontogenesis.mjs';
const exec = promisify(execFile);
export const title = '전선 형성';
export const note = `\nG = max|∂b′/∂x| / (√2 k₁ σ_b) (지표). 진동 지수 R이 ${RLIM}을 넘으면 해상도 한계로 보고 적분을 멈춘다 (명세 16). 독립 코드와 기준 고유값은 \`verify/frontogenesis.py\`(NumPy, SciPy)다.\n`;
const MODE = 'web/sims/frontogenesis/mode.json';
const run = (UH, th, o = {}) => memo('front-run', { files: ['verify/frontogenesis_run.mjs', MODE], args: { UH, th, o } }, async () => JSON.parse((await exec(process.execPath, ['verify/frontogenesis_run.mjs', JSON.stringify({ UH, th, o })], { maxBuffer: 1 << 28 })).stdout));
const eig = () => memo('front-eig', { files: ['verify/frontogenesis.py'], env: pyVersion() }, async () => { fs.writeFileSync('tmp/front_eig_in.json', JSON.stringify({ UH: [10, 20, 25] })); await python(['verify/frontogenesis.py', 'eig', 'tmp/front_eig_in.json', 'tmp/front_eig_out.json']); return JSON.parse(fs.readFileSync('tmp/front_eig_out.json', 'utf8')); });
const ref = (UH, th, days) => memo('front-py', { files: ['verify/frontogenesis.py', MODE], args: [UH, th, days], env: pyVersion() }, async () => JSON.parse(await python(['verify/frontogenesis.py', 'run', UH, th, days])));
const DAYS = 86400, d1 = v => (v / DAYS).toFixed(2), pc = (a, b) => `${((a / b - 1) * 100).toFixed(2)} %`;
const good = r => r.rows.filter(q => q.sfc.R <= RLIM && q.top.R <= RLIM); // 해상도 한계 전의 기록
const first = (r, f) => { const q = r.rows.find(f); return q ? q.t : null; };
const rms = (a, b) => { let e = 0, n = 0; for (let i = 0; i < a.length; i++) { e += (a[i] - b[i]) ** 2; n += b[i] ** 2; } return Math.sqrt(e / n); };
export default async () => {
  const rows = [], all = [];
  const E = eig(), lin = [10, 20, 25].map(UH => run(UH, 1e-6, { days: 10, stop: false }));
  const bud = run(20, 1, { days: 2, budget: true, stop: false });
  const full = run(20, 1, { days: 10, stop: false, snaps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }), py = ref(20, 1, 10);
  const shear = [10, 15, 20, 25].map(UH => run(UH, 1));
  const fine = run(20, 1, { nx: 512, nz: 129, dt: 50 });
  const e = await E, L = await Promise.all(lin); all.push(...L);
  L.forEach((r, i) => { const UH = [10, 20, 25][i], s = slope(r.rows, 6 * DAYS, 10 * DAYS), ref = e[UH].s64[0]; rows.push(row(`F1 선형 성장률 (U_H = ${UH} m/s, θ′₀ = 10⁻⁶ K, 6~10일 지표 파수 1 진폭의 로그 기울기)`, `체비셰프 고유값 ${(ref * DAYS).toFixed(4)} 일⁻¹`, `${(s * DAYS).toFixed(4)} 일⁻¹ (${pc(s, ref)})`, '상대 차이 1 % 이하', Math.abs(s / ref - 1) <= 0.01)); });
  const q = e.qg; rows.push(row('F2 (a) 고유값 코드의 비점성 분기, 준지균 극한 (Ri = 10⁴, μ = 1.571)', `Eady 식 ${q.eady.toExponential(4)} s⁻¹`, `${q.s[0].toExponential(4)} s⁻¹ (${(q.s[0] / q.eady - 1).toExponential(1)})`, '상대 차이 10⁻³ 이하', Math.abs(q.s[0] / q.eady - 1) <= 1e-3));
  const cv = [10, 20, 25].map(UH => Math.abs(e[UH].s96[0] / e[UH].s64[0] - 1));
  rows.push(row('F2 (b) 점성 고유값의 수렴: 64차와 96차 (U_H = 10, 20, 25 m/s)', '0', cv.map(v => v.toExponential(1)).join(', '), '상대 차이 10⁻⁶ 이하', cv.every(v => v <= 1e-6)));
  rows.push(row('F2b 비지균·확산 효과 (참고): 점성 고유값과 Eady 식, 비점성 고유값의 차이 (U_H = 10, 20, 25 m/s)', '기준 없음', [10, 20, 25].map(UH => `${pc(e[UH].s64[0], e[UH].eady)}, ${pc(e[UH].s64[0], e[UH].inviscid[0])}`).join(' / '), '기준 없음', null));
  const B = await bud; all.push(B);
  rows.push(row('F3 에너지 수지 (기본 설정, 2일, 초점성·확산 포함): |E(2일) − E(0) − ∫(C + D)dt| / ∫(|C| + |D|)dt', '0', B.budget.resid.toExponential(2), '5×10⁻³ 이하', B.budget.resid <= 5e-3));
  const Fu = await full, P = await py; all.push(Fu);
  const errs = [1, 2, 3, 4, 5].map(d => rms(Fu.snaps[d], P.snaps[d])), late = [6, 7, 8, 9, 10].map(d => rms(Fu.snaps[d], P.snaps[d]));
  rows.push(row('F4 독립 코드 (기본 설정): 1~5일 지표 b′의 상대 RMS 차이', 'NumPy 구현', errs.map(v => v.toExponential(1)).join(', '), '각각 10⁻⁶ 이하', errs.every(v => v <= 1e-6)));
  rows.push(row('F4 독립 코드 (참고): 6~10일 지표 b′의 상대 RMS 차이 (해상도 한계 뒤 포함)', '기준 없음', late.map(v => v.toExponential(1)).join(', '), '기준 없음', null));
  const S = await Promise.all(shear); all.push(...S); const D = S[2], g = good(D), lastg = g.at(-1);
  rows.push(row('F5 전선 형성 (기본 설정): 해상도 한계 전 마지막 값의 지표 G와 지표 와도/f', 'G ≥ 2, ζ/f ≥ 1', `G ${lastg.sfc.G.toFixed(2)}, ζ/f ${lastg.sfc.z.toFixed(2)} (${d1(lastg.t)}일, 적분 중단 ${D.stopped ? d1(D.stopped) + '일' : '없음'})`, 'G 2 이상, ζ/f 1 이상', lastg.sfc.G >= 2 && lastg.sfc.z >= 1));
  const wb = D.rows.filter(q => q.t >= DAYS && q.t <= 3 * DAYS), mwb = wb.reduce((a, q) => a + q.wb, 0) / wb.length;
  rows.push(row('F6 2차 순환의 방향 (기본 설정, 1~3일 평균 ∫∫w b′ dx dz)', '양수', `${mwb.toExponential(2)} m³ s⁻³`, '0보다 큼', mwb > 0));
  const tz = S.map(r => first(r, q => q.sfc.z >= 1 && q.sfc.R <= RLIM)), tv = tz.map(t => t ?? Infinity);
  rows.push(row('F7 시어 의존성: 지표 와도가 f에 이르는 시각 (U_H = 10, 15, 20, 25 m/s, θ′₀ = 1 K)', 'U_H가 클수록 이름', tz.map(t => t === null ? '10일 초과' : d1(t) + '일').join(', '), '단조 감소', tv[0] >= tv[1] && tv[1] > tv[2] && tv[2] > tv[3] && tv[3] < Infinity));
  const Fi = await fine; all.push(Fi); const gf = good(Fi).at(-1), t2 = r => first(r, q => q.sfc.G >= 2 && q.sfc.R <= RLIM);
  rows.push(row('F8 해상도 (참고): 512 × 129, Δt = 50 s. ζ = f 시각, G = 2 시각, 적분 중단 시각, 그때의 G·전선 폭', `256 × 65: ${d1(tz[2])}, ${d1(t2(D))}, ${D.stopped ? d1(D.stopped) : '-'}일, G ${lastg.sfc.G.toFixed(2)}, ${(lastg.sfc.width / 1e3).toFixed(0)} km`, `${d1(first(Fi, q => q.sfc.z >= 1))}, ${d1(t2(Fi))}, ${Fi.stopped ? d1(Fi.stopped) : '-'}일, G ${gf.sfc.G.toFixed(2)}, ${(gf.sfc.width / 1e3).toFixed(0)} km`, '기준 없음', null));
  const cfl = Math.max(...all.map(r => r.cfl)), ok = all.every(r => r.ok);
  rows.push(row('F9 계산 상태: 값이 유한함, 쿠랑 수', '정상', `${ok ? '정상' : '이상'}, ${cfl.toFixed(2)}`, '정상, 1 이하', ok && cfl <= 1));
  for (const [r, nm] of [[D, '기본 설정'], [S[3], 'U_H = 25 m/s']]) {
    const gg = good(r), mn = k => gg.reduce((a, q) => q[k] < a[0] ? [q[k], q.t] : a, [Infinity, 0]), [qm, qt] = mn('qmin'), [rx, rt] = mn('rixz'), [rl, lt] = mn('riloc');
    rows.push(row(`F10 국지 안정도 (참고, ${nm}, 해상도 한계까지): q_b/q_b(기본), Ri_xz, Ri_loc의 최솟값 (시각)`, '기준 없음', `${(qm / gg[0].q0).toFixed(2)} (${d1(qt)}일), ${rx.toFixed(2)} (${d1(rt)}일), ${rl.toFixed(2)} (${d1(lt)}일)`, '기준 없음', null));
  }
  rows.push(row('적분 중단 시각 (참고, θ′₀ = 1 K): U_H = 10, 15, 20, 25 m/s', '해상도 한계 (R > 1.05)', S.map(r => r.stopped ? d1(r.stopped) + '일' : '10일까지 없음').join(', '), '기준 없음', null));
  return rows;
};
