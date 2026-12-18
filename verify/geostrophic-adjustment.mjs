// 지균 조절 검증 표. 기준은 docs/specs/14-geostrophic-adjustment.md (확정본)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { memo } from '../scripts/cache.mjs';
import { row } from './util.mjs';
const exec = promisify(execFile);
export const title = '지균 조절';
export const note = '\n선형 이론의 최종 상태는 처음 상태의 선형 위치 소용돌이도를 푸리에 공간에서 역산해 구했다 (명세 14). 비교는 5일에서 끝나는 관성 주기 한 번의 시간 평균장으로, 원점에서 반지름 R_c = L + 3L_d 안에서 했다.\n';
const run = a => memo('geostrophic-run', { files: ['verify/geostrophic_run.mjs'], args: a }, async () => JSON.parse((await exec(process.execPath, ['verify/geostrophic_run.mjs', JSON.stringify(a)], { maxBuffer: 1 << 26 })).stdout));
const pc = v => `${(v * 100).toFixed(2)} %`, e1 = v => v.toExponential(1);
export default async () => {
  const rows = [], L3 = [500, 1000, 2000];
  // 오래 걸리는 계산을 모두 먼저 띄운다
  const disp = [2.5e6, 1e7].map(lam => run({ what: 'dispersion', lam }));
  const cons = run({ what: 'conserve' });
  const hump = L3.map(L => run({ what: 'adjust', p: { wind: false, L, lat: 45 }, o: { A: 1 } }));
  const vort = L3.map(L => run({ what: 'adjust', p: { wind: true, L, lat: 45 }, o: { Ro: 0.01 } }));
  const lat = [30, 60].map(la => run({ what: 'adjust', p: { wind: false, L: 1000, lat: la }, o: { A: 1 } }));
  const big = [500, 1000].flatMap(L => [run({ what: 'adjust', p: { wind: false, L, lat: 45 }, o: { A: 10 } }), run({ what: 'adjust', p: { wind: true, L, lat: 45 }, o: { vm: 1 } })]);
  const wide = run({ what: 'adjust', p: { wind: false, L: 2000, lat: 45 }, o: { A: 1, n: 512, L: 4e7, sponge: { x0: 1.7e7, w: 3e6, s0: 1 / 3600 } } });
  const all = [];
  for (const [i, lam] of [2.5e6, 1e7].entries()) {
    const r = await disp[i]; all.push(r); const err = Math.abs(r.omega / r.exact - 1);
    rows.push(row(`G1 관성중력파 진동수 (동서 파장 ${(lam / 1e3).toLocaleString('en')} km, 45°)`, `${r.exact.toExponential(4)} s⁻¹`, `${r.omega.toExponential(4)} s⁻¹ (상대 오차 ${e1(err)})`, '10⁻³ 이하', err <= 1e-3));
  }
  const c = await cons; all.push(c);
  rows.push(row('G2 보존 (흡수층·초점성 없음, 높이 혹 10 m, 2일): 질량, E_NL의 상대 변화', '0, 0', `${e1(c.mass)}, ${e1(c.energy)}`, '10⁻¹², 10⁻⁴ 이하', c.mass <= 1e-12 && c.energy <= 1e-4));
  const cmp = (name, r) => { all.push(r); rows.push(row(name, '선형 이론의 최종 상태', `η ${pc(r.eta)}, 바람 ${pc(r.wind)} (원점 η ${r.eta0.toFixed(4)} m, 이론 ${r.eta0th.toFixed(4)} m)`, 'η 3 %, 바람 5 % 이하', r.eta <= 0.03 && r.wind <= 0.05)); };
  const H = await Promise.all(hump), V = await Promise.all(vort), A = await Promise.all(lat);
  L3.forEach((L, i) => cmp(`G3 높이 혹 (A = 1 m, L = ${L.toLocaleString('en')} km, 45°): 시간 평균장의 상대 L2 오차`, H[i]));
  L3.forEach((L, i) => cmp(`G4 소용돌이 바람 (Ro = 0.01, L = ${L.toLocaleString('en')} km, 45°): 시간 평균장의 상대 L2 오차`, V[i]));
  [...H, ...V].forEach((r, i) => { const d = r.ratio / r.theory - 1; rows.push(row(`G5 남는 에너지 비 E/E₀ (${i < 3 ? '높이 혹' : '소용돌이'}, L = ${L3[i % 3].toLocaleString('en')} km)`, r.theory.toFixed(4), `${r.ratio.toFixed(4)} (${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} %)`, '±10 %', Math.abs(d) <= 0.1)); });
  [30, 60].forEach((la, i) => cmp(`G6 높이 혹 (A = 1 m, L = 1,000 km, ${la}°): 시간 평균장의 상대 L2 오차`, A[i]));
  const B = await Promise.all(big); all.push(...B);
  B.forEach((r, i) => rows.push(row(`G8 화면 진폭 (참고, ${i % 2 ? '소용돌이 v_m = 1 m/s' : '높이 혹 A = 10 m'}, L = ${[500, 1000][i >> 1].toLocaleString('en')} km, 45°)`, '선형 이론의 최종 상태', `η ${pc(r.eta)}, 바람 ${pc(r.wind)}, E/E₀ ${r.ratio.toFixed(4)} (이론 ${r.theory.toFixed(4)})`, '기준 없음', null)));
  const W = await wide; all.push(W);
  rows.push(row('G9 영역 40,000 km (512², 참고): 높이 혹 L = 2,000 km', `20,000 km: η ${pc(H[2].eta)}, 바람 ${pc(H[2].wind)}`, `η ${pc(W.eta)}, 바람 ${pc(W.wind)}`, '기준 없음', null));
  const cfl = Math.max(...all.filter(r => r.cfl !== undefined).map(r => r.cfl));
  rows.push(row('G7 계산 상태: 값이 유한함, (c + max|u|)·Δt·k_max', '정상', `${all.every(r => r.ok) ? '정상' : '이상'}, ${cfl.toFixed(2)}`, '정상, 2 이하', all.every(r => r.ok) && cfl <= 2));
  return rows;
};
