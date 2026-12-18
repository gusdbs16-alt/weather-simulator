// 전선 형성 시험 (명세 docs/specs/16-frontogenesis.md). 빠른 것은 frontogenesis.test.mjs, 전체 표는 verify/frontogenesis.mjs
import { Front, DAY } from '../web/sims/frontogenesis/physics.js';
import { readFileSync } from 'node:fs';

const MODES = JSON.parse(readFileSync(new URL('../web/sims/frontogenesis/mode.json', import.meta.url))).modes;
export const RLIM = 1.05; // 진동 지수의 한계 (명세 16 해상도 한계)

/** UH [m/s], th [K], o: { nx, nz, dt, kappa, nuHours, days, stop(해상도 한계에서 멈춤, 기본 true), budget(매 스텝 에너지 수지), snaps(지표 b′를 저장할 날) }.
 *  1시간마다 기록: t, amp(지표 b′ 파수 1 진폭), 경계 면 진단(G, z, width, R), qmin, rixz, riloc, wb. 멈춘 경우 stopped에 시각 */
export function run(UH = 20, th = 1, o = {}) {
  const mode = MODES.find(m => m.UH === UH); if (!mode) throw new Error('모드 없음: U_H = ' + UH);
  const s = new Front({ UH, th0: th, mode, nx: o.nx || 256, nz: o.nz || 65, dt: o.dt || 100, kappa: o.kappa ?? 5, nuHours: o.nuHours ?? 3 });
  const per = Math.round(3600 / s.cfg.dt), hours = Math.round((o.days ?? 10) * 24), rows = [], snaps = {}, want = new Set(o.snaps || []);
  let cfl = 0, ok = true, stopped = null, bud = null;
  if (o.budget) { const b = s.budget(); bud = { E0: b.E, I: 0, A: 0, prev: b }; }
  const record = h => {
    const d = s.diag(), H = s.health(); cfl = Math.max(cfl, H.cfl); ok &&= H.ok;
    rows.push({ t: h * 3600, amp: 2 * Math.hypot(s.q[4][1], s.q[5][1]), sfc: d.sfc, top: d.top, qmin: d.qmin, rixz: d.rixz, riloc: d.riloc, wb: d.wb, q0: d.q0, wind: H.wind });
    if (want.has(h / 24)) { const { nx } = s; let m = 0; for (let i = 0; i < nx; i++) m += s.g.b[i] / nx; snaps[h / 24] = Array.from(s.g.b.subarray(0, nx), v => v - m); }
    return d;
  };
  record(0);
  for (let h = 1; h <= hours; h++) {
    for (let k = 0; k < per; k++) {
      s.step();
      if (bud) { const b = s.budget(), p = bud.prev; bud.I += 0.5 * (b.C + b.D + p.C + p.D) * s.cfg.dt; bud.A += 0.5 * (Math.abs(b.C) + Math.abs(b.D) + Math.abs(p.C) + Math.abs(p.D)) * s.cfg.dt; bud.prev = b; }
    }
    const d = record(h);
    if (!ok) break;
    if (o.stop !== false && (d.sfc.R > RLIM || d.top.R > RLIM)) { stopped = h * 3600; break; }
  }
  const out = { UH, th, rows, cfl, ok, stopped, snaps };
  if (bud) out.budget = { resid: Math.abs(bud.prev.E - bud.E0 - bud.I) / bud.A, E0: bud.E0, E: bud.prev.E, I: bud.I };
  return out;
}

/** 로그 진폭의 최소제곱 기울기 [1/s] (t₀~t₁ [s]) */
export function slope(rows, t0, t1) {
  const r = rows.filter(q => q.t >= t0 - 1 && q.t <= t1 + 1), n = r.length, mx = r.reduce((a, q) => a + q.t, 0) / n, my = r.reduce((a, q) => a + Math.log(q.amp), 0) / n;
  return r.reduce((a, q) => a + (q.t - mx) * (Math.log(q.amp) - my), 0) / r.reduce((a, q) => a + (q.t - mx) ** 2, 0);
}
export { DAY, MODES };
