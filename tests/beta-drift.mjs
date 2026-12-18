// 베타 표류 시험 (명세 docs/specs/15-beta-drift.md). 빠른 것은 beta-drift.test.mjs, 전체 표는 verify/beta-drift.mjs
import { make, center, displacement, invariants, split, vmax0, HOUR } from '../web/sims/beta-drift/physics.js';

/** hours 시간 적분하며 1시간마다 중심 변위를 기록. p: { Vm, b, lat }, o: make의 선택 (field: true면 마지막 와도장을 base64로).
 *  결과: rows [{ t, dx, dy, dist, heading }], cfl 최대, ok, split(ψ₁ − ψ₂의 상대 크기 최대), v0(처음 최대 풍속) */
export function run(p = { Vm: 40, b: 1, lat: 20 }, o = {}, hours = 72) {
  const s = make(p, o), per = Math.round(HOUR / s.cfg.dt), rows = [{ t: 0, dx: 0, dy: 0, dist: 0, heading: 0 }], v0 = vmax0(s); let cfl = 0, ok = true, sp = split(s);
  for (let h = 1; h <= hours; h++) {
    for (let k = 0; k < per; k++) s.step();
    const H = s.health(); cfl = Math.max(cfl, H.cfl); ok &&= H.ok; sp = Math.max(sp, split(s));
    rows.push({ t: h * HOUR, ...displacement(s, center(s)) });
  }
  const out = { rows, cfl, ok, split: sp, v0, s };
  if (o.field) { s.fresh(); out.field = Buffer.from(Float64Array.from(s.g.q1).buffer).toString('base64'); }
  return out;
}

/** B2: 초점성 없음, 기본 설정. 한 층 에너지와 엔스트로피의 상대 변화 */
export function conserve(hours = 24) {
  const s = make({ Vm: 40, b: 1, lat: 20 }, { nuHours: 0 }), a = invariants(s), per = Math.round(HOUR / s.cfg.dt);
  for (let k = 0; k < hours * per; k++) s.step();
  const b = invariants(s); return { E: Math.abs(b.E / a.E - 1), Z: Math.abs(b.Z / a.Z - 1), ok: s.health().ok, split: split(s) };
}
