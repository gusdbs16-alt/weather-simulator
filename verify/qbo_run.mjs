// 준2년 진동 검증용 실행. 사용: node verify/qbo_run.mjs '<JSON>' → 진단 JSON (명세 docs/specs/18-qbo.md)
// JSON: { A, c, west, dz, dt, ztop, sign, years, skip(버리는 햇수), pair(부호를 바꾼 계산과 비교), steady(끝의 정상 진단), half(반주기 대칭) }
import { Qbo, YEAR, DAY, A0 } from '../web/sims/qbo/physics.js';

const o = JSON.parse(process.argv[2] || '{}');
const { years = 20, skip = 0, pair = false, steady = false, half = false } = o;
const opt = { A: o.A ?? A0, c: o.c ?? 30, west: o.west ?? true, dz: o.dz ?? 50, dt: o.dt ?? 3600, ztop: o.ztop ?? 18e3, months: 0 };
const LV = [5, 6, 7, 8, 9, 10, 11].map(k => k * 1e3); // 고도 22~28 km (대류권계면 17 km 위 5~11 km)


const s = new Qbo({ ...opt, sign: 1 }), s2 = pair ? new Qbo({ ...opt, sign: -1 }) : null;
const dt = opt.dt, nstep = Math.round(years * YEAR / dt), n0 = Math.round(skip * YEAR / dt), T0 = n0 * dt;
// 고도별 서풍·동풍 시작 시각 (명세 '진동 진단의 정의'): 마지막 0 교차 시각을 기억했다가 ±2 m/s 문턱을 넘으면 기록
const L = LV.map(() => ({ st: 0, last: NaN, W: [], E: [] }));
let prev = LV.map(z => s.at(z)), late = [Infinity, -Infinity], qmax = 0, symErr = 0, umax = 0, leak = 0, nl = 0, ext = [Infinity, -Infinity];
const daily = half ? [] : null, perDay = Math.round(DAY / dt);
for (let n = 1; n <= nstep; n++) {
  s.step(); if (s2) s2.step();
  qmax = Math.max(qmax, s.budget());
  if (!Number.isFinite(s.u[0])) { console.log(JSON.stringify({ blowup: s.t })); process.exit(0); }
  if (s2 && n % perDay === 0) { let m = 0, a = 0; for (let k = 0; k < s.K; k++) { m = Math.max(m, Math.abs(s.u[k] + s2.u[k])); a = Math.max(a, Math.abs(s.u[k])); } symErr = Math.max(symErr, a > 0 ? m / a : 0); }
  if (n <= n0) { prev = LV.map(z => s.at(z)); continue; }
  const t = s.t;
  LV.forEach((z, i) => {
    const v = s.at(z), p = prev[i], q = L[i];
    if ((p < 0 && v >= 0) || (p > 0 && v <= 0)) q.last = t - dt * v / (v - p); // 선형 보간한 0 교차 시각
    if (v >= 2 && q.st !== 1) { if (q.st === -1) q.W.push(q.last); q.st = 1; }
    else if (v <= -2 && q.st !== -1) { if (q.st === 1) q.E.push(q.last); q.st = -1; }
    prev[i] = v;
  });
  const v25 = s.at(8e3); ext = [Math.min(ext[0], v25), Math.max(ext[1], v25)];
  if (t >= T0 + (nstep * dt - T0) / 2) late = [Math.min(late[0], v25), Math.max(late[1], v25)]; // 구간 뒤쪽 절반의 25 km 극값 (화면 구간 진단)
  for (const v of s.u) umax = Math.max(umax, Math.abs(v));
  leak += s.leak(); nl++;
  if (daily && n % perDay === 0) daily.push(Float64Array.from(s.u));
}
const out = { opt: { ...opt, years, skip }, budget: qmax, ext, late, u25: s.at(8e3), leak: leak / Math.max(nl, 1), onsets: LV.map((z, i) => ({ z: 17 + z / 1e3, W: L[i].W, E: L[i].E })), T0: n0 * dt, T1: nstep * dt };
if (pair) out.sym = symErr;
if (steady) { // 끝의 ∂ū/∂t: 한 단계 더 적분해 차분
  const u0 = Float64Array.from(s.u); s.step(); let d = 0, m = 0; for (let k = 0; k < s.K; k++) { d = Math.max(d, Math.abs(s.u[k] - u0[k]) / dt); m = Math.max(m, Math.abs(u0[k])); }
  out.steady = { u: Array.from(u0), zc: Array.from(s.zc), dudt: d, umax: m };
}
if (daily) { // 반주기 대칭 (Q11, 참고): 25 km 서풍 시작 간격의 평균을 반주기로 써서 ū(t + P/2) + ū(t)의 상대 L2
  const W = out.onsets[3].W, P = W.length > 1 ? (W.at(-1) - W[0]) / (W.length - 1) : NaN;
  if (Number.isFinite(P)) { const h = Math.round(P / 2 / DAY); let e = 0, a = 0; for (let i = 0; i + h < daily.length; i++) for (let k = 0; k < s.K; k++) { e += (daily[i + h][k] + daily[i][k]) ** 2; a += daily[i][k] ** 2; } out.half = Math.sqrt(e / a); }
}
console.log(JSON.stringify(out));
