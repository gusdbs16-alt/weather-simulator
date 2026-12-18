// 적도 가열 반응 검증 표. 기준은 docs/specs/17-equatorial-heating.md
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row, pyVersion } from './util.mjs';
import { LS } from '../web/sims/equatorial-heating/physics.js';
const exec = promisify(execFile);
export const title = '적도 가열에 대한 대기 반응';
export const note = '\n참조 해는 `verify/equatorial_heating.py`(NumPy, SciPy)가 장파 근사 없이 푼 정상해다. 동서는 푸리에 급수, 남북은 Δy_ref = 7.8 km의 2차 차분이다. 상대 L2 차이는 |y| ≤ 4,000 km에서 잰다. 감쇠 길이는 가열 바깥에서 ln|φ|(서쪽은 ln|φ/c − u|)를 직선 적합해 구한다 (명세 17 E9).\n';
const run = q => memo('eqh-run', { files: ['verify/equatorial_run.mjs', 'verify/equatorial_heating.py'], args: q, env: q.mode === 'steady' ? pyVersion() : null },
  async () => JSON.parse((await exec(process.execPath, ['verify/equatorial_run.mjs', JSON.stringify(q)], { maxBuffer: 1 << 26 })).stdout));
const e = v => v.toExponential(1), p2 = v => `${(v * 100).toFixed(2)} %`, km = v => `${Math.round(v).toLocaleString('en')} km`;
const three = r => `u ${p2(r.u)}, v ${p2(r.v)}, φ ${p2(r.p)}`;
export default async () => {
  const rows = [];
  const K = run({ mode: 'kelvin' });
  const base = { mode: 'steady', tau: 2.5, a: 0, dx: 125e3, dt: 1200, nref: [2048], gill: false };
  const E3 = run({ ...base, nref: [2048, 1024], gill: true }), E4 = run({ ...base, a: 1, gill: true }), E5 = run({ ...base, tau: 5 }), E6 = run({ ...base, dx: 250e3, dt: 2400 });
  const D = [1, 10].map(tau => run({ ...base, tau, nref: [] })); // 화면 진단만
  const k = await K;
  rows.push(row('E1 켈빈파 (α = 0, 가열 없음, 동서 파수 1, 10일): 위상속도, max|v|/max|u|, 에너지 상대 변화', 'c = 50 m/s, 0, 0', `${k.speed.toFixed(4)} m/s (${e(k.speed / 50 - 1)}), ${e(k.vr)}, ${e(k.de)}`, '상대 오차 2×10⁻³ 이하, 3×10⁻² 이하, 10⁻⁶ 이하', Math.abs(k.speed / 50 - 1) <= 2e-3 && k.vr <= 3e-2 && k.de <= 1e-6));
  const [a3, a4, a5, a6] = await Promise.all([E3, E4, E5, E6]), S = [a3, a4, a5];
  rows.push(row('E2 질량 수지 (1/α = 2.5일, a = 0, t = 16/α): ΣφΔA와 정상값 −c²ΣQΔA/α의 상대 차', '0', e(a3.mass), '10⁻⁶ 이하', a3.mass <= 1e-6));
  const ok3 = r => r.err.u <= 0.02 && r.err.p <= 0.02 && r.err.v <= 0.04;
  [['E3 정상해 (적도 대칭 가열, 1/α = 2.5일)', a3], ['E4 정상해 (북쪽 가열·남쪽 냉각, a = 1, 1/α = 2.5일)', a4], ['E5 정상해 (약한 감쇠, 1/α = 5일)', a5]].forEach(([nm, r]) =>
    rows.push(row(`${nm}: 참조 해에 대한 상대 L2 오차 (|y| ≤ 4,000 km)`, '참조 해', three(r.err), 'u, φ 2 % 이하, v 4 % 이하', ok3(r))));
  const ru = a6.err.u / a3.err.u, rp = a6.err.p / a3.err.p;
  rows.push(row('E6 격자 수렴: Δ = 250 km(Δt = 2,400 s)와 125 km의 오차 비 (E3 설정)', '2차 정확도이면 4', `u ${ru.toFixed(2)}, φ ${rp.toFixed(2)} (250 km: ${three(a6.err)})`, 'u, φ 3 이상', ru >= 3 && rp >= 3));
  const tn = S.map(r => r.tend);
  rows.push(row('E7 정상 도달 (E3, E4, E5의 끝): ‖∂U/∂t‖_E / (α‖U‖_E)', '0', tn.map(e).join(', '), '10⁻⁴ 이하', tn.every(v => v <= 1e-4)));
  rows.push(row('E8 참조 해의 남북 격자 (참고): Δy_ref = 15.6 km와 7.8 km 참조 해의 상대 L2 차이 (E3 설정)', '기준 없음', three(a3.refgrid), '기준 없음', null));
  rows.push(row('E9 Gill 장파 근사 해석해와의 상대 L2 차이 (참고): 모델 / 참조 해 (E3, E4)', '기준 없음', `E3 ${three(a3.gill.model)} / ${three(a3.gill.ref)}; E4 ${three(a4.gill.model)} / ${three(a4.gill.ref)}`, '기준 없음', null));
  const d3 = a3.decay, d4 = a4.decay, L = LS / 1e3;
  rows.push(row('E9 가열 바깥의 감쇠 길이 (참고, E3): 동쪽 켈빈파, 서쪽 로스비파(n = 1). 해석해 / 참조 해 / 모델', `ε⁻¹L* = ${km(L / a3.eps)}, (3ε)⁻¹L* = ${km(L / (3 * a3.eps))}`, `동쪽 ${km(d3.gill.east)} / ${km(d3.ref.east)} / ${km(d3.model.east)}, 서쪽 ${km(d3.gill.west)} / ${km(d3.ref.west)} / ${km(d3.model.west)}`, '기준 없음', null));
  rows.push(row(`E9 가열 바깥의 감쇠 길이 (참고, E4): 반대칭 φ의 서쪽 감쇠 (y = ${km(d4.model.y)}, 로스비파 n = 2). 해석해 / 참조 해 / 모델`, `(5ε)⁻¹L* = ${km(L / (5 * a4.eps))}`, `${km(d4.gill.west)} / ${km(d4.ref.west)} / ${km(d4.model.west)}`, '기준 없음', null));
  const side = x => x >= 0 ? `동쪽 ${km(x)}` : `서쪽 ${km(-x)}`, ns = y => y >= 0 ? `북쪽 ${km(y)}` : `남쪽 ${km(-y)}`;
  const say = d => `적도 동풍 최대 ${(-d.umin).toFixed(1)} m/s (${side(d.xmin)}), 서풍 최대 ${d.umax.toFixed(1)} m/s (${side(d.xmax)}), 최대 풍속 ${d.wmax.toFixed(1)} m/s, 가열 중심 하층 수렴 ${d.conv.toFixed(2)}×10⁻⁶ s⁻¹, 최저 φ/g ${d.hmin.toFixed(1)} m (${side(d.xh)}, ${ns(d.yh)}), 정상 도달 지표 ${e(d.tend)}`;
  const [d1, d10] = await Promise.all(D);
  [['1/α = 2.5일, a = 0', a3], ['1/α = 2.5일, a = 1', a4], ['1/α = 5일, a = 0', a5], ['1/α = 1일, a = 0', d1], ['1/α = 10일, a = 0', d10]].forEach(([nm, r]) =>
    rows.push(row(`화면 진단 (참고, ${nm}, 적분 30일): 동서 위치는 가열 중심, 남북 위치는 적도 기준, 정상 도달 지표는 ‖∂U/∂t‖_E / (α‖U‖_E)`, '기준 없음', say(r.screen || r.end), '기준 없음', null)));
  const all = [k, a3, a4, a5, a6, d1, d10], cfl = Math.max(...all.map(r => r.cfl)), fine = all.every(r => r.ok);
  rows.push(row('E10 계산 상태 (모든 계산): 값이 유한함, (ck_max + βL_y)Δt', '정상', `${fine ? '정상' : '이상'}, ${cfl.toFixed(3)}`, '정상, 2 이하', fine && cfl <= 2));
  rows.push(row('참조 해의 확인 (참고): 연립방정식 잔차의 최댓값, 버린 나이퀴스트 모드의 가열 계수 / 평균 계수', '기준 없음', `${e(Math.max(...[a3, a4, a5, a6].map(r => r.check.residual)))}, ${e(a3.check.nyquist / a3.check.f0)}`, '기준 없음', null));
  return rows;
};
