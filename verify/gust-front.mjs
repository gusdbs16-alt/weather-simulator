// 돌풍전선 검증 표. 기준은 docs/specs/01-gust-front.md
import * as C from '../tests/cases.mjs';
import { row, pct, profiles } from './util.mjs';
export const title = '돌풍전선';
export const note = '\n기준값: Straka et al. (1993) Table IV(전선 위치), Table V(나머지). 괄호는 같은 논문의 엇갈린 격자 기준해 REFS.\n';
export default () => {
  const P = profiles();
  const r = C.straka(100), f = C.straka(50), band = (v, a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return v >= lo - 0.05 * Math.abs(lo) && v <= hi + 0.05 * Math.abs(hi); };
  const mm = (n, v, a, b, u = 'm/s') => row(n, `${a} (${b}) ${u}`, `${v.toFixed(2)} ${u}`, '두 기준해 범위 ±5 %', band(v, a, b));
  // 소용돌이: 기압 최저점(둘레보다 0.3 hPa 이상 낮은 국소 최소) 가운데, 전선 앞머리와 같은 방향(음)의 와도가 감싸고 있는 곳
  const p = r.s.field('p'), eta = r.s.field('vort'), nx = r.s.nx, rot = [], anti = []; for (let k = 3; k < 40; k++) for (let i = 5; i < nx - 5; i++) { const v = p[k * nx + i]; let mn = true, ring = 0, n = 0; for (let a = -5; a <= 5 && mn; a++) for (let b = -5; b <= 5; b++) { const kk = k + a; if (kk < 0 || (!a && !b)) continue; const q = p[kk * nx + i + b]; if (q < v) { mn = false; break; } if (Math.max(Math.abs(a), Math.abs(b)) === 5) { ring += q; n++; } } if (mn && ring / n - v > 30) (eta[k * nx + i] < 0 ? rot : anti).push([((i + 0.5) / 10).toFixed(1), ((k + 0.5) / 10).toFixed(1)]); }
  const cn = C.closedConservation(), so = C.soundWave();
  return [
    row('전선 위치 (적분 15분, 지표 θ′ = −1 K)', '15,537 m', `${r.front.toFixed(0)} m (${pct(r.front, 15537)})`, '±1.5 %', Math.abs(r.front / 15537 - 1) <= 0.015),
    row('θ′ 최저', '−9.77 K', `${r.th[0].toFixed(2)} K`, '±0.5 K', Math.abs(r.th[0] + 9.77) <= 0.5),
    mm('u 최대', r.u[1], 36.46, 35.02), mm('u 최소', r.u[0], -15.19, -16.32), mm('w 최대', r.w[1], 12.93, 13.28), mm('w 최소', r.w[0], -15.95, -16.11),
    row('전선 선단과 회전 방향이 같은 소용돌이의 수', '3개', `${rot.length}개 (${rot.map(q => q[0] + ' km').join(', ')}), 반대 방향 ${anti.length}개`, '3개', rot.length === 3),
    row('p′ 최소, 최대', '−5.14 (−5.55), 2.87 (2.49) hPa', `${r.p[0].toFixed(2)}, ${r.p[1].toFixed(2)} hPa`, '참고', null),
    row('격자 간격 50 m에서의 전선 위치', '15,537 m', `${f.front.toFixed(0)} m (${pct(f.front, 15537)})`, '참고', null),
    row('건조 공기 질량 보존', '0', Math.abs(r.dMass).toExponential(1), '10⁻¹² 이하', Math.abs(r.dMass) <= 1e-12),
    row('온위 총량 보존 (보존형 확산, 닫힌 영역)', '0', cn.theta.toExponential(1), '10⁻¹² 이하', cn.theta <= 1e-12),
    row('음파의 한 주기 후 진폭비 (해석해)', '1', so.amp.toFixed(4), '±0.5 %', Math.abs(so.amp - so.expect) <= 0.005),
    row('선형 중력파 (Python 해석해)', '0', `상대 L2 오차 ${(P.gravity_wave_l2 * 100).toFixed(1)} %`, '5 % 이하', P.gravity_wave_l2 <= 0.05),
  ];
};
