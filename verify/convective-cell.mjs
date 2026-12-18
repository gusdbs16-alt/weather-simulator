// 대류셀 검증 표. 기준은 docs/specs/13-convective-cell.md (확정본)
import * as T from '../tests/convective-cell.mjs';
import * as M from '../tests/moist.mjs';
import * as P from '../web/sims/convective-cell/physics.js';
import * as CM1 from './cm1.mjs';
import { row, pct, python } from './util.mjs';
export const title = '대류셀';
export const note = '\nCM1 r22.0은 전체 폭 160 km를 계산하고, 이 모델은 x = 0을 대칭면으로 둔 반쪽을 계산해 누적 강수를 2배한다. CM1 설정은 `verify/cm1.mjs`의 `cellPatch`, 진단은 `verify/cm1_read.py`다.\n';
const e = v => v.toExponential(1), min = t => (t / 60).toFixed(0);
/** CM1 행에서 명세 13의 요약 (첫 정점, 60분 강수, 최고 구름 꼭대기) */
function cm1Summary(rows) {
  const pk = T.firstPeak(rows);
  return { peak: pk ? pk.wmax : 0, tpeak: pk ? pk.t : null, rain60: rows.find(r => r.t === 3600)?.rain ?? null, top: Math.max(...rows.map(r => r.top)) };
}
export default async () => {
  const rows = [];
  // CM1 세 경우를 먼저 띄워 두고 (다른 프로세스), 이 모델을 계산하는 동안 돌게 한다
  const cm1 = CM1.have() ? Object.fromEntries([12, 14, 16].map(q => [q, CM1.run(`cell-q${q}`, 'supercell', CM1.cellPatch(), CM1.soundingText(P.sounding(q / 1000), 1e5, { top: 20500 }), { threads: 4 })])) : null;
  const v = T.rest(); rows.push(row('C1 정지 대기 (기포 없음, q_v0 = 14, 1시간): 최대 풍속', '0', `${e(v)} m/s`, '10⁻⁶ m/s 이하', v <= 1e-6));
  const c = M.conserve();
  rows.push(row('C2 보존 (기본 설정 2시간): 건조 공기 질량, 물 + 강수의 상대 오차, 음수 셀', '0, 0, 0', `${e(c.mass)}, ${e(c.water)}, ${c.neg}`, '10⁻¹², 10⁻¹², 0', c.mass <= 1e-12 && c.water <= 1e-12 && c.neg === 0));
  rows.push(row('C3 미세물리', '명세 12 M3, M4', '습윤 공통 솔버 보고서 참고', '같음', null));
  const runs = {};
  for (const q of [12, 14, 16]) runs[q] = T.run({ q0: q });
  const S = Object.fromEntries(Object.entries(runs).map(([q, r]) => [q, T.summary(r.rows)]));
  // C4: CM1과 비교
  for (const q of [12, 14, 16]) {
    const me = S[q];
    if (!cm1) { rows.push(row(`C4 CM1 비교 (q_v0 = ${q})`, 'CM1 없음', '–', '–', false)); continue; }
    const nc = await cm1[q];
    const ref = cm1Summary(JSON.parse(await python(['verify/cm1_read.py', 'cell', nc])).rows);
    const ok = ref.tpeak !== null && me.tpeak !== null && Math.abs(me.peak / ref.peak - 1) <= 0.15 && Math.abs(me.tpeak - ref.tpeak) <= 300 && Math.abs(me.rain60 / ref.rain60 - 1) <= 0.25 && Math.abs(me.top - ref.top) <= 1000;
    rows.push(row(`C4 CM1 비교 (q_v0 = ${q} g/kg): 첫 정점 w와 시각, 60분 누적 강수, 최고 구름 꼭대기`,
      `${ref.peak.toFixed(1)} m/s (${min(ref.tpeak)}분), ${(ref.rain60 / 1e3).toFixed(1)} t/m, ${(ref.top / 1e3).toFixed(1)} km`,
      `${me.peak.toFixed(1)} m/s (${min(me.tpeak)}분, ${pct(me.peak, ref.peak)}), ${(me.rain60 / 1e3).toFixed(1)} t/m (${pct(me.rain60, ref.rain60)}), ${(me.top / 1e3).toFixed(1)} km`,
      '±15 %, ±5분, ±25 %, ±1 km', ok));
  }
  // C5: 기본 설정의 생애주기
  const d = S[14];
  rows.push(row('C5 (가) 첫 정점', '5 m/s 이상의 첫 극대', d.tpeak === null ? '없음' : `${d.peak.toFixed(1)} m/s (${min(d.tpeak)}분)`, '10 m/s 이상', d.peak >= 10));
  rows.push(row('C5 (나) 지면 강수율 최대 시각', '첫 정점보다 늦음', `${min(d.trate)}분 (${d.rate.toFixed(0)} mm/h)`, '첫 정점 뒤', d.tpeak !== null && d.trate > d.tpeak));
  rows.push(row('C5 (다) 그 시각 강수 최대 위치에서 10 km 안·고도 3 km 아래의 최소 w', '하강류', `${d.down.toFixed(1)} m/s`, '−2 m/s 이하', d.down <= -2));
  rows.push(row('C5 (라) 그 시각 최하층 θ′ 최소', '냉기', `${d.th1.toFixed(2)} K`, '−1 K 이하', d.th1 <= -1));
  rows.push(row('C5 (마) 첫 정점 30분 뒤 |x| ≤ 5 km, z ≤ 5 km의 최대 w', '소멸', d.core30 === null ? '–' : `${d.core30.toFixed(1)} m/s (정점의 ${(d.core30 / d.peak * 100).toFixed(0)} %)`, '정점의 50 % 미만', d.core30 !== null && d.core30 < 0.5 * d.peak));
  rows.push(row('C6 첫 정점의 q_v0 의존성 (12, 14, 16 g/kg)', '증가', `${S[12].peak.toFixed(1)}, ${S[14].peak.toFixed(1)}, ${S[16].peak.toFixed(1)} m/s`, '단조 증가', S[12].peak < S[14].peak && S[14].peak < S[16].peak));
  const hi = T.summary(T.run({ q0: 14 }, { dx: 250 }).rows);
  rows.push(row('C7 해상도 (Δx = Δz = 250 m, 참고)', `500 m: ${d.peak.toFixed(1)} m/s (${min(d.tpeak)}분), ${(d.rain60 / 1e3).toFixed(1)} t/m`, `${hi.peak.toFixed(1)} m/s (${min(hi.tpeak)}분), ${(hi.rain60 / 1e3).toFixed(1)} t/m`, '기준 없음', null));
  rows.push(row('계산 상태 (CFL, 확산 수)', '정상', Object.values(runs).every(r => r.ok) ? '정상' : '이상', '정상', Object.values(runs).every(r => r.ok)));
  return rows;
};
