// 태풍 검증 표. 기준은 docs/specs/10-typhoon.md (확정본)
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as T from '../tests/typhoon.mjs';
import * as P from '../web/sims/typhoon/physics.js';
import * as CM1 from './cm1.mjs';
import { memo } from '../scripts/cache.mjs';
import { row, pct, python } from './util.mjs';
const exec = promisify(execFile);
export const title = '태풍';
export const note = '\n잠재 강도는 tcpyPI(`verify/typhoon_pi.py`)에 이 모델의 기본장 사운딩을 넣어 구했다. P5의 CM1은 경계층 혼합 경향의 단위 오류를 고친 r22.0이다(`verify/cm1_pblfix.py`, 명세 10). 고치지 않은 r22.0과의 비교는 기준 없는 행으로 함께 적는다. 두 CM1 모두 R_d와 c_p를 이 모델의 값(287, 1004 J/kg/K)으로 바꿔 빌드했다(`verify/cm1_constfix.py`). CM1 설정은 `verify/cm1.mjs`의 `typhoonPatch`(시간 간격 10 s), 진단은 `verify/cm1_read.py`다. 모든 평균은 9~12일째(t = 8~12일, 96시간)의 1시간 간격 값 97개의 평균이다. Δp는 같은 시각 바깥 경계 셀과의 최하층 기압 차다.\n';
const CASES = [['기본 (28 °C, C_K/C_D 1.0)', 28, 1], ['26 °C', 26, 1], ['30 °C', 30, 1], ['C_K/C_D 0.5', 28, 0.5], ['C_K/C_D 1.5', 28, 1.5]];
const f1 = v => v.toFixed(1), km = v => (v / 1000).toFixed(0);
/** 이 모델 한 경우 (따로 프로세스, 결과 저장) */
const mine = (args) => memo('typhoon-run', { files: ['verify/typhoon_run.mjs'], args }, async () => JSON.parse((await exec(process.execPath, ['verify/typhoon_run.mjs', ...args.map(String)], { maxBuffer: 1 << 26 })).stdout));
export default async () => {
  const rows = [];
  // 긴 계산을 모두 먼저 띄운다: 이 모델 7개(다섯 경우, Δt 10 s, C_K = 0)와 CM1 다섯 개
  const runs = CASES.map(([, sst, ck]) => mine([sst, ck, 12]));
  const half = mine([28, 1, 12, 10, 4]), noflux = mine([28, 1, 12, 0, 0, 1]);
  const ref = (root, name) => CM1.have(root) ? CASES.map(([, sst, ck], i) => CM1.run(`${name}-${i}`, 'hurricane_axisymmetric', CM1.typhoonPatch(sst, ck), CM1.tableText(P.DUNION), { threads: 4, root })) : null;
  const cm1 = ref(CM1.FIXED, 'typhoon-fixed'), orig = ref(CM1.ROOT, 'typhoon'); // 둘 다 먼저 띄운다
  // 빠른 시험
  const b = T.balanced(); rows.push(row('P1 균형 소용돌이 24시간 (물리 과정 없음): 최대 접선풍 변화, 최대 |w|', '0, 0', `${(b.dv * 100).toFixed(3)} %, ${b.wmax.toExponential(1)} m/s`, '2 % 이하, 0.05 m/s 이하', b.dv <= 0.02 && b.wmax <= 0.05));
  const w = T.budget(); rows.push(row('P2 물 수지 2일: |ΔW − (증발 − 강수)|/W₀', '0', w.err.toExponential(1), '10⁻¹⁰ 이하', w.err <= 1e-10));
  rows.push(row('P3 포화 조정', '명세 12 M3', '습윤 공통 솔버 보고서 참고', '같음', null));
  const R = await Promise.all(runs), M = R.map(r => ({ v: T.window(r.rows, 8, 12), dp: T.window(r.rows, 8, 12, 'dp'), rmw: T.window(r.rows, 8, 12, 'rmw') }));
  // P4: 잠재 강도의 비
  fs.mkdirSync('tmp', { recursive: true }); fs.writeFileSync('tmp/typhoon_pi.json', JSON.stringify({ sounding: R[0].sounding, cases: CASES.map(c => c.slice(1)) }));
  const pi = JSON.parse(await python(['verify/typhoon_pi.py', 'tmp/typhoon_pi.json'])).pi;
  for (let i = 1; i < CASES.length; i++) {
    const a = M[i].v / M[0].v, e = pi[i] / pi[0];
    rows.push(row(`P4 ${CASES[i][0]}: 9~12일 평균 V_max의 비 (기본에 대해)`, `잠재 강도의 비 ${e.toFixed(3)} (${f1(pi[i])}/${f1(pi[0])} m/s)`, `${a.toFixed(3)} (${f1(M[i].v)}/${f1(M[0].v)} m/s), ${pct(a, e)}`, '±15 %', Math.abs(a / e - 1) <= 0.15));
  }
  // P5: CM1
  for (const [set, fixed] of [[cm1, true], [orig, false]]) for (let i = 0; i < CASES.length; i++) {
    if (!set) { if (fixed) rows.push(row(`P5 CM1 비교 (${CASES[i][0]})`, 'CM1 없음', '–', '–', false)); continue; }
    const r = JSON.parse(await python(['verify/cm1_read.py', 'typhoon', await set[i]])).rows;
    const c = { v: T.window(r, 8, 12), dp: T.window(r, 8, 12, 'dp'), rmw: T.window(r, 8, 12, 'rmw') / 1000 }, m = M[i];
    const ok = Math.abs(m.v / c.v - 1) <= 0.15 && Math.abs(m.dp / c.dp - 1) <= 0.15 && Math.abs(m.rmw - c.rmw) <= 12;
    rows.push(row(`${fixed ? 'P5 CM1 비교' : '참고: 고치지 않은 CM1 r22.0'} (${CASES[i][0]}): 9~12일 평균 V_max, Δp, RMW`, `${f1(c.v)} m/s, ${f1(c.dp)} hPa, ${f1(c.rmw)} km`, `${f1(m.v)} m/s (${pct(m.v, c.v)}), ${f1(m.dp)} hPa (${pct(m.dp, c.dp)}), ${f1(m.rmw)} km`, fixed ? '±15 %, ±15 %, ±12 km' : '기준 없음', fixed ? ok : null));
  }
  const h = await half, hv = T.window(h.rows, 8, 12), hd = T.window(h.rows, 8, 12, 'dp');
  rows.push(row('P5b 시간 간격 10 s, 음파 소단계 4 (참고): 9~12일 평균 V_max, Δp', `20 s: ${f1(M[0].v)} m/s, ${f1(M[0].dp)} hPa`, `${f1(hv)} m/s (${pct(hv, M[0].v)}), ${f1(hd)} hPa (${pct(hd, M[0].dp)})`, '기준 없음', null));
  // P6: 구조
  const s = R[0].structure;
  rows.push(row('P6 (가) 눈벽의 기울기: 고도 5 km의 RMW > 최하층 RMW', '바깥으로 기욺', `${f1(s.rmw5 / 1e3)} km > ${f1(s.rmw1 / 1e3)} km`, '참', s.rmw5 > s.rmw1));
  rows.push(row('P6 (나) 대칭축 T − T̄ 최대 (고도 20 km 아래)', '상층 온난핵', `${km(s.zT)} km, ${f1(s.Tmax)} K`, '고도 5~18 km, 5 K 이상', s.zT >= 5e3 && s.zT <= 18e3 && s.Tmax >= 5));
  rows.push(row('P6 (다) 최하층(250 m) u (RMW ~ RMW + 300 km)', '유입', `최대 ${s.umaxIn.toFixed(2)} m/s`, '모두 음수', s.inflow));
  rows.push(row('P6 (라) 고도 5 km 면의 w 최대와 그 위치, 대칭축의 w', '눈벽과 눈', `${s.wmax5.toFixed(2)} m/s, ${km(s.rw)} km (RMW₅ ${km(s.rmw5)} km), 축 ${s.waxis.toFixed(3)} m/s`, 'w 최대 1 m/s 이상, 0.5~1.5 RMW₅, |축 w| < 0.1 w 최대', s.wmax5 >= 1 && s.rw >= 0.5 * s.rmw5 && s.rw <= 1.5 * s.rmw5 && Math.abs(s.waxis) < 0.1 * s.wmax5));
  rows.push(row('P6 (마) u 최대(유출) (고도 20 km 아래, 반지름 1,400 km 안)', '상층 유출', `${km(s.zu)} km, ${f1(s.umax)} m/s`, '고도 10 km 위, 5 m/s 이상', s.zu > 10e3 && s.umax >= 5));
  // P7: C_K = 0
  const n = await noflux, days = Array.from({ length: 12 }, (_, d) => T.window(n.rows, d, d + 1)), m412 = T.window(n.rows, 3, 12), dmax = Math.max(...days);
  rows.push(row('P7 C_K = 0: 4~12일째 평균 V_max, 12일 동안 1일 평균 V_max의 최대', '15 m/s (초기값) 미만, 20 m/s 미만', `${f1(m412)} m/s, ${f1(dmax)} m/s (${days.indexOf(dmax) + 1}일째)`, '< 15 m/s, < 20 m/s', m412 < 15 && dmax < 20));
  const all = [...R, h, n], cfl = Math.max(...all.flatMap(r => r.rows.map(x => x.cfl)));
  rows.push(row('계산 상태: 값이 모두 유한함, 1시간마다 잰 이류 쿠랑 수 (|u|/Δr + |w|/Δz)Δt의 최대', '정상', `${all.every(r => r.ok) ? '정상' : '이상'}, ${cfl.toFixed(2)}`, '정상, 1.4 이하 (RK3·5차 풍상의 안정 한계 약 1.4)', all.every(r => r.ok) && cfl <= 1.4));
  return rows;
};
