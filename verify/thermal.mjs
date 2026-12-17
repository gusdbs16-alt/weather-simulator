// 열기포 검증 표. 기준은 docs/specs/07-thermal.md (확정본)
import * as T from '../tests/thermal.mjs';
import { row, pct, python } from './util.mjs';
export const title = '열기포';
export const note = '\n독립 코드(`verify/thermal.py`)는 비탄성 방정식을 투영법으로 풀며, 웹 솔버의 완전 압축성 방정식과 식의 꼴과 이산화가 다르다. 상승량은 초기 열기포 안에 있던 공기의 질량 가중 평균 고도가 높아진 거리다.\n';
export default async () => {
  const rows = [], times = [180, 360, 540], show = o => `w ${o.wmax.toFixed(2)} m/s, 상승 ${o.rise.toFixed(0)} m`, far = (a, b) => Math.abs(a / b - 1);
  for (const G of [0, 6]) { const v = T.rest(G); rows.push(row(`정지 대기 유지 (Γ = ${G} K/km, 10분)`, '0', `${v.toExponential(1)} m/s`, '10⁻⁶ m/s 이하', v <= 1e-6)); }
  const c = T.conserve(); rows.push(row('건조 공기 질량 보존', '0', c.mass.toExponential(1), '10⁻¹² 이하', c.mass <= 1e-12), row('온위 총량 보존', '0', c.theta.toExponential(1), '10⁻¹² 이하', c.theta <= 1e-12));
  const [a, b] = T.similar(); [2, 4, 6, 8].forEach((t, i) => rows.push(row(`상사: Δθ 4배, K 2배, 무차원 시각 ${t}`, `w ${a[i].w.toFixed(3)}, 상승 ${a[i].z.toFixed(3)}`, `w ${b[i].w.toFixed(3)} (${pct(b[i].w, a[i].w)}), 상승 ${b[i].z.toFixed(3)} (${pct(b[i].z, a[i].z)})`, '±3 %', far(b[i].w, a[i].w) <= 0.03 && far(b[i].z, a[i].z) <= 0.03)));
  const ref = await Promise.all([0, 3].map(async G => JSON.parse(await python(['verify/thermal.py', 2, 250, G, 10, 12.5, 540, 180]))));
  [0, 3].forEach((G, j) => T.run({ G }, times).out.forEach((o, i) => { const r = ref[j][i]; rows.push(row(`독립 비탄성 코드와 비교: Γ = ${G} K/km, ${times[i] / 60}분`, `${show(r)}, θ′ ${r.thmax.toFixed(2)} K`, `${show(o)}, θ′ ${o.thmax.toFixed(2)} K (${pct(o.wmax, r.wmax)}, ${pct(o.rise, r.rise)}, ${pct(o.thmax, r.thmax)})`, '각각 ±5 %', far(o.wmax, r.wmax) <= 0.05 && far(o.rise, r.rise) <= 0.05 && far(o.thmax, r.thmax) <= 0.05)); }));
  const lo = T.run({}, times).out, hi = T.run({}, times, { dx: 12.5 }).out; times.forEach((t, i) => rows.push(row(`격자 간격 12.5 m와 비교: ${t / 60}분`, show(hi[i]), `${show(lo[i])} (${pct(lo[i].wmax, hi[i].wmax)}, ${pct(lo[i].rise, hi[i].rise)})`, '±5 %', far(lo[i].wmax, hi[i].wmax) <= 0.05 && far(lo[i].rise, hi[i].rise) <= 0.05)));
  const top = [2, 4, 6].map(G => T.highest(G)); rows.push(row('안정층의 최고 상승 고도 (Γ = 2, 4, 6 K/km)', `${top.map(q => q.cap.toFixed(0)).join(', ')} m보다 낮음`, top.map(q => `${q.z.toFixed(0)} m (${(q.at / 60).toFixed(1)}분)`).join(', '), 'Γ가 클수록 낮고 상한보다 낮음', top.every((q, i) => q.z < q.cap && (!i || q.z < top[i - 1].z))));
  return rows;
};
