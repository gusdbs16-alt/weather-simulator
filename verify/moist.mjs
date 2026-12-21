// 습윤 공통 솔버 검증 표. 기준은 docs/specs/12-moist.md (확정본)
import fs from 'node:fs';
import * as T from '../tests/moist.mjs';
import * as CM1 from './cm1.mjs';
import { row, pct, python } from './util.mjs';
export const title = '습윤 공통 솔버';
export const note = '\nM3, M4, T3의 독립 계산은 `verify/moist.py`(같은 식을 따로 옮기고 포화 조정은 이분법으로 푼 것), M7의 참조 해는 CM1 r22.0 (`verify/cm1.mjs`의 `bf02Patch`, 진단은 `verify/cm1_read.py`)이다. CM1은 R_d와 c_p를 이 모델의 값(287, 1004 J/kg/K)으로 바꿔 빌드한 r22.0이다(`verify/cm1_constfix.py`).\n';
const e = v => v.toExponential(1);
export default async () => {
  const rows = [], b02 = CM1.have() ? CM1.run('bf02', 'squall_line', CM1.bf02Patch(), '\n', { threads: 4 }) : null; // 다른 프로세스로 먼저 띄운다
  for (const r of T.regression(100)) rows.push(row(`M1 건조 회귀 (${r.geom === 'slab' ? 'x–z 열기포' : 'r–z 회전 소용돌이'}, 100스텝)`, '비트 단위로 같음', r.same ? '같음' : '다름', '같음', r.same));
  const c = T.conserve(); // 대류셀 기본 설정 2시간
  rows.push(row('M2 보존: 건조 공기 질량 (대류셀 2시간)', '0', e(c.mass), '10⁻¹² 이하', c.mass <= 1e-12));
  rows.push(row('M2 보존: 물 총량 + 지면 강수', '0', e(c.water), '10⁻¹² 이하', c.water <= 1e-12));
  rows.push(row('M5 양수: 매 스텝 음수인 물 변수 셀 수', '0', `${c.neg} (음수 보정량 누계 ${e(c.fixed)} kg)`, '0', c.neg === 0));
  fs.mkdirSync('tmp', { recursive: true }); fs.writeFileSync('tmp/moist_in.json', JSON.stringify(T.implCases()));
  const py = JSON.parse(await python(['verify/moist.py', 'tmp/moist_in.json']));
  for (const [name, [dT, dq, nfull]] of Object.entries(py.sat)) rows.push(row(`M3 포화 조정: ${name} 6개 (모두 증발 ${nfull}개)`, '독립 Python (이분법)', `ΔT ${e(dT)} K, Δq_c ${e(dq)} kg/kg`, '10⁻³ K, 10⁻⁶ kg/kg 이하', dT <= 1e-3 && dq <= 1e-6));
  rows.push(row('M4 Kessler: 무작위 상태 1000개의 A, C, E, v_r, T', '독립 Python', `상대 차 최대 ${Object.entries(py.kesMax).map(([k, v]) => `${k} ${e(v)}`).join(', ')}`, '상대 10⁻¹⁰ 또는 절대 10⁻¹⁸', py.kes === 0));
  for (const r of T.rest()) rows.push(row(`M6 습윤 정지 대기 1시간: ${r.name}`, '0', `${e(r.v)} m/s`, '10⁻⁶ m/s 이하', r.v <= 1e-6));
  // M7: BF02 습윤 기포, CM1과 비교
  if (!b02) rows.push(row('M7 BF02 습윤 기포 (CM1)', 'CM1 없음', '–', '–', false));
  else {
    const nc = await b02;
    const ref = JSON.parse(await python(['verify/cm1_read.py', 'bf02', nc])).rows.find(r => r.t === 1000), me = T.bubble();
    const ok = Math.abs(me.wmax / ref.wmax - 1) <= 0.1 && Math.abs(me.top - ref.top) <= 200 && Math.abs(me.zm / ref.zm - 1) <= 0.03;
    rows.push(row('M7 BF02 습윤 기포 1000초: 최대 w, θ_ρ′ = 0.5 K 최고 고도, θ_ρ′ > 0의 질량 가중 고도', `CM1 ${ref.wmax.toFixed(2)} m/s, ${ref.top.toFixed(0)} m, ${ref.zm.toFixed(0)} m`,
      `${me.wmax.toFixed(2)} m/s (${pct(me.wmax, ref.wmax)}), ${me.top.toFixed(0)} m (${(me.top - ref.top).toFixed(0)} m), ${me.zm.toFixed(0)} m (${pct(me.zm, ref.zm)})`, '±10 %, ±200 m, ±3 %', ok));
  }
  const P = T.periodic, pm = P.mirror(), pc = P.conserve(), ps = P.shift(), pr = P.still();
  rows.push(row('M8 (가) 주기 경계: 정지 대기의 기포 20분, 벽 경계 반쪽 계산과 w의 최대 차', `최대 w ${pm.w.toFixed(1)} m/s`, `${e(pm.d)} m/s`, '10⁻⁶ m/s 이하', pm.d <= 1e-6));
  rows.push(row('M8 (나) 시어와 기포 1시간: 건조 공기 질량, 물 + 강수, x 운동량의 오차', '0, 0, 0', `${e(pc.mass)}, ${e(pc.water)}, ${e(pc.mom)}`, '각각 10⁻¹² 이하', pc.ok && Math.max(pc.mass, pc.water, pc.mom) <= 1e-12));
  rows.push(row('M8 (다) 기포를 37칸 옮긴 계산 20분: 되돌린 w의 최대 차', '0', `${e(ps)} m/s`, '10⁻⁶ m/s 이하', ps <= 1e-6));
  rows.push(row('M8 (라) 시어가 있는 기본장 1시간: 최대 |w|, u의 변화', '0, 0', `${e(pr.w)}, ${e(pr.u)} m/s`, '각각 10⁻⁶ m/s 이하', Math.max(pr.w, pr.u) <= 1e-6));
  for (const r of T.coefficients()) rows.push(row(`T1 난류 계수: ${r.name}`, '해석값', e(r.err), '상대 10⁻¹² 이하', r.err <= 1e-12));
  const t2 = T.turbOperator();
  rows.push(row('T2 난류 연산자 1시간 (r–z 닫힌 원통): 각운동량 총량의 상대 변화', '0', e(t2.amom), '10⁻¹² 이하', t2.amom <= 1e-12));
  rows.push(row('T2 운동에너지 단조 감소', '감소', t2.mono ? '감소' : '증가한 스텝 있음', '감소', t2.mono));
  rows.push(row('T2 강체 회전에서 셀마다 M의 상대 변화', '0', e(t2.solid), '10⁻¹⁴ 이하', t2.solid <= 1e-14));
  const t2c = T.turbOperator(1, 'cm1');
  rows.push(row("T2 난류 연산자 1시간, CM1 꼴: 각운동량 총량의 상대 변화, 운동에너지", '0, 단조 감소', `${e(t2c.amom)}, ${t2c.mono ? '감소' : '증가한 스텝 있음'}`, '10⁻¹² 이하, 감소', t2c.amom <= 1e-12 && t2c.mono));
  rows.push(row('T3 해면 플럭스 50개: u*, H, E', '독립 Python', `상대 차 최대 ${e(py.sfc)}`, '10⁻¹² 이하', py.sfc <= 1e-12));
  const s = T.surfaceSign();
  rows.push(row('T3 따뜻하고 건조한 바다 위 한 스텝: 최하층 Δθ, Δq_v, Δu', 'Δθ > 0, Δq_v > 0, Δu < 0', `${e(s.dth)} K, ${e(s.dq)}, ${e(s.du)} m/s`, '부호', s.dth > 0 && s.dq > 0 && s.du < 0));
  const tc = T.tinyCloud();
  rows.push(row('T4 포화 판정 문턱: 불포화 공기에 q_c = 10⁻²⁰⁰ kg/kg', 'N_m² 차이 0, K_v = 0', `${e(tc.dN2)} s⁻², ${e(tc.kvTiny)} m²/s`, '0, 0', tc.dN2 === 0 && tc.kvTiny === 0));
  const sp = T.sideSponge(); rows.push(row('T5 옆 흡수층: 위 흡수층 아래에서 θ, u, v의 상대 변화와 w의 비 (20초)', '0, 1보다 작음', `${e(sp.side)}, ${sp.w.toFixed(3)}`, '10⁻¹⁴ 이하, 0.97 미만', sp.side <= 1e-14 && sp.w < 0.97));
  return rows;
};
