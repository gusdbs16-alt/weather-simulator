// 난류 검증 표. 기준은 docs/specs/08-turbulence.md (확정본)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as T from '../tests/turbulence.mjs';
import { row, pct } from './util.mjs';
export const title = '난류';
export const note = '\n웹 솔버는 방문자의 그래픽카드에서 단정밀도로 계산한다. 이 표는 같은 WGSL 코드를 Node의 WebGPU 구현(Dawn)으로 실행한 결과다. 독립 코드(`verify/turbulence.py`)는 배정밀도 실수 FFT를 쓰고 비선형항을 발산형으로 계산한다.\n';
const py = async (n, Re, workers) => JSON.parse((await promisify(execFile)(process.env.PYTHON || 'python', ['verify/turbulence.py', n, Re], { env: { ...process.env, FFT_WORKERS: String(workers), OMP_NUM_THREADS: '1' }, maxBuffer: 1 << 26 })).stdout);
const f = v => v.toExponential(1), worst = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
export default async () => {
  const rows = [], jobs = Math.max(4, +(process.env.VERIFY_JOBS || 4)), ref = Promise.all([[64, 100, 2], [64, 200, 2], [128, 100, jobs / 2 | 0], [128, 200, jobs / 2 | 0]].map(a => py(...a)));
  rows.push(row(`사용한 WebGPU 어댑터`, '–', await T.adapter(), '–', null));
  const u1 = await T.abc(); rows.push(row('ABC 흐름 (Re = 50, t = 5): 정확해 u(0)e^(−t/Re)와의 차이', '0', `최대값의 ${f(u1)}`, '10⁻⁴ 이하', u1 <= 1e-4));
  const tg = { 200: await T.taylorGreen(200), 100: await T.taylorGreen(100) }, g = tg[200];
  rows.push(row('비발산: 출력 시각(t = 5, 10, 15)의 최대 |∇·u|·Δx/V₀', '0', f(Math.max(tg[200].div, tg[100].div)), '10⁻⁵ 이하', Math.max(tg[200].div, tg[100].div) <= 1e-5));
  rows.push(row('에너지 수지 (Re = 200, t = 0~15): |ΔE − ∫2Z/Re dt| / ΔE', '0', `${(g.budget * 100).toFixed(4)} %`, '0.5 % 이하', g.budget <= 5e-3));
  const sym = Math.max(tg[200].face, tg[100].face); rows.push(row('대칭: x, y, z = 0, π 면의 법선 속도 (t = 5, 10, 15)', '0', `${f(sym)} V₀`, '10⁻⁴ V₀ 이하', sym <= 1e-4));
  const z = await T.flat(); rows.push(row('z와 무관한 흐름 (Re = 200): 1마다 잰 엔스트로피 Z의 최대 증가', '0 이하', `${f(z)} Z(0)`, '10⁻⁵ Z(0) 이하', z <= 1e-5));
  const [p64a, p64b, p128a, p128b] = await ref;
  for (const [Re, a, b] of [[100, p64a, p128a], [200, p64b, p128b]]) {
    const s = T.summary(tg[Re].s, Re), q = T.summary(a.E.map((E, i) => ({ t: i * 0.02, E, Z: a.Z[i] })), Re), h = T.summary(b.E.map((E, i) => ({ t: i * 0.02, E, Z: b.Z[i] })), Re);
    const de = worst(s.e, q.e), dz = worst(s.z, q.z); rows.push(row(`독립 코드 64³과 비교 (Re = ${Re}): t = 0~15의 E/E(0), Z/max Z 최대 차이`, `E(15)/E(0) ${q.e[15].toFixed(4)}`, `${s.e[15].toFixed(4)}, 차이 ${f(de)}, ${f(dz)}`, '각각 0.005 이하', de <= 5e-3 && dz <= 5e-3));
    const dh = worst(s.e, h.e), pk = Math.abs(s.peak / h.peak - 1), wh = Math.abs(s.when / h.when - 1); rows.push(row(`독립 코드 128³과 비교 (Re = ${Re}): E/E(0), 최대 소산율과 그 시각`, `${h.peak.toFixed(5)} (t = ${h.when.toFixed(2)})`, `${s.peak.toFixed(5)} (t = ${s.when.toFixed(2)}), ${pct(s.peak, h.peak)}, ${pct(s.when, h.when)}, E 차이 ${f(dh)}`, 'E 0.01 이하, 소산율·시각 ±5 %', dh <= 0.01 && pk <= 0.05 && wh <= 0.05));
  }
  return rows;
};
