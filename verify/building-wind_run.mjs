// 빌딩풍 계산 하나를 돌려 결과를 JSON으로 내보낸다 (그래픽카드를 쓰는 프로세스). 사용: node verify/building-wind_run.mjs '{"kind":"tg",...}'
// kind: adapter | tg (B1, B1b) | po (B3) | pr (B2b) | spin (선행 영역: B3b, B3c) | planes (유입면 시간열) | main (본 영역) | sym (B5) | scale (B11)
import * as T from '../tests/building-wind.mjs';
const q = JSON.parse(process.argv[2]), P = T.P, note = m => process.stderr.write(m + '\n'), r4 = a => Array.from(a, x => +x.toPrecision(5));
const VAR = [2, 2, 2, 3, 3, 4, 4, 5, 6, 6, 5, 4, 4, 3, 3, 2, 2, 2, 2]; // B3의 2~6 m 격자 (합 64 m)
const layout = name => name.startsWith('drv') ? P.driverSetup(P.mainGrid(), { dir: name === 'drv45' ? 45 : 0 }) : P.mainSetup(P.mainGrid(), { boxes: P.boxes(name === 'two' ? { layout: 'two', H: 120, W: 72, S: 16 } : {}) });
let out;
if (q.kind === 'tg') { const S = T.STRETCH, g = k => k ? S[k] : null; out = await T.taylorGreen(q.plane, q.n, g(q.da), g(q.db), q.dtf ?? 1); }
else if (q.kind === 'po') out = await T.poiseuille(q.normal, q.vary ? VAR : undefined);
else if (q.kind === 'adapter') out = await T.adapter();
else if (q.kind === 'pr') { // rhs: 'smooth' | 'op' (state에서 시작한 운용 중의 우변)
  const s = layout(q.grid); let kind = q.rhs;
  if (q.rhs === 'op') { const sd = T.driver(P.mainGrid()), st = T.readState(q.state, sd.N); kind = q.grid.startsWith('drv') ? { init: st } : { init: T.fillMain(s, sd, st), uc: T.bulk(st[0], sd) }; }
  const r = await T.pressure(s, kind); out = { rate: r.rate, back: r.back, fin: r.fin, r: r.r };
}
else if (q.kind === 'spin') out = await T.precursor({ ...q, note });
else if (q.kind === 'planes') out = await T.planes(q);
else if (q.kind === 'sym') out = await T.symmetry(q);
else if (q.kind === 'scale') out = await T.scaling(q);
else if (q.kind === 'main') {
  // 쿠랑 수나 확산 수가 한도를 넘어 멈춘 계산은 그 사실을 결과로 낸다 (표가 Δt를 줄여 다시 부른다)
  const r = await T.coupled({ ...q, note }).catch(err => { if (/쿠랑 수/.test(err.message)) return { stop: err.message }; throw err; }), { s, mean: m } = r, { nx, ny, nz } = s ?? {};
  out = r.stop ? { stop: r.stop } : { worst: r.worst, ms: r.ms, uc: r.uc, t: r.t, dt: r.dt, nx, ny, nz, xf: r4(s.xf), xc: r4(s.xc), yc: r4(s.yc), zc: r4(s.zc) };
  if (m) {
    const id = (i, j, k) => i + nx * (j + ny * k), cu = c => 0.5 * (m.u[c] + (c % nx < nx - 1 ? m.u[c + 1] : m.u[c])), cv = (i, j, k) => 0.5 * (m.v[id(i, j, k)] + m.v[id(i, (j + 1) % ny, k)]);
    // 평가 고도(셋째 칸)의 수평면: 평균 수평 풍속, 셀 중심의 평균 바람
    // 간격을 1/mm로 한 계산(B8)은 원래 격자의 칸(mm³칸)으로 평균해 낸다: plane은 (nx/mm)·(ny/mm)개
    const mm = q.m ?? 1, k0 = 2, pl = { spd: [], u: [], v: [] };
    for (let j = 0; j < ny; j += mm) for (let i = 0; i < nx; i += mm) {
      let a = 0, b = 0, d = 0; for (let kk = 0; kk < mm; kk++) for (let jj = 0; jj < mm; jj++) for (let ii = 0; ii < mm; ii++) { const c = id(i + ii, j + jj, k0 * mm + kk); a += m.spd[c]; b += cu(c); d += cv(i + ii, j + jj, k0 * mm + kk); }
      pl.spd.push(a / mm ** 3); pl.u.push(b / mm ** 3); pl.v.push(d / mm ** 3);
    }
    const ctr = a => { const o = []; for (let i = 0; i < a.length; i += mm) o.push(0.5 * (a[i] + a[i + mm - 1])); return r4(o); };
    out.plane = { spd: r4(pl.spd), u: r4(pl.u), v: r4(pl.v), x: ctr(s.xc), y: ctr(s.yc) };
    // 고도 q.level의 수평면 (B7): 셀 중심의 평균 바람을 위아래 칸에서 선형 보간
    if (q.level) { const k = s.zc.findIndex(z => z > q.level), w = (q.level - s.zc[k - 1]) / (s.zc[k] - s.zc[k - 1]), lv = { u: [], v: [] }; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { lv.u.push(cu(id(i, j, k - 1)) * (1 - w) + cu(id(i, j, k)) * w); lv.v.push(cv(i, j, k - 1) * (1 - w) + cv(i, j, k) * w); } out.level = { z: q.level, u: r4(lv.u), v: r4(lv.v) }; }
    // y 평균한 ⟨u⟩, ⟨v⟩ (x–z 단면, 면의 값), 그리고 y = 0 (두 칸 평균)의 ⟨u⟩, ⟨w⟩
    const ym = k => { const o = new Float64Array(nx * nz); for (let kk = 0; kk < nz; kk++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o[i + nx * kk] += m[k][id(i, j, kk)] / ny; return o; };
    out.ymean = { u: r4(ym('u')), v: r4(ym('v')), w: r4(ym('w')) };
    // 지면 응력의 y 평균 (x마다): 첫 층 검사체적 아랫면의 값
    out.ground = { tx: r4(ym('tx').slice(0, nx)), ty: r4(ym('ty').slice(0, nx)) };
    // U_r: 유입면(y 평균)의 고도 100 m 평균 풍속 (셀 중심 값의 선형 보간)
    { const k = s.zc.findIndex(z => z > 100), w = (100 - s.zc[k - 1]) / (s.zc[k] - s.zc[k - 1]), at = a => a[nx * (k - 1)] * (1 - w) + a[nx * k] * w; out.ur = Math.hypot(at(out.ymean.u), at(out.ymean.v)); }
    const j0 = ny / 2, sec = k => { const o = []; for (let kk = 0; kk < nz; kk++) for (let i = 0; i < nx; i++) o.push(0.5 * (m[k][id(i, j0 - 1, kk)] + m[k][id(i, j0, kk)])); return r4(o); };
    out.section = { u: sec('u'), w: sec('w') };
    // 난류 통계의 y 평균 분포: 유입면 옆 칸(i = 0)과 x = 0 옆 칸
    const col = i => { const o = { su: [], sv: [], sw: [], uw: [], vw: [] }; for (let k = 0; k < nz; k++) { let a = 0, b = 0, c2 = 0, d = 0, d2 = 0; for (let j = 0; j < ny; j++) { const c = id(i, j, k), u = cu(c), v = cv(i, j, k), w = 0.5 * (m.w[c] + (k + 1 < nz ? m.w[c + nx * ny] : 0)); a += m.uu[c] - u * u; b += m.vv[c] - v * v; c2 += m.ww[c] - w * w; d += m.uw[c] - u * w; d2 += m.vw[c] - v * w; } o.su.push(Math.sqrt(Math.max(a / ny, 0))); o.sv.push(Math.sqrt(Math.max(b / ny, 0))); o.sw.push(Math.sqrt(Math.max(c2 / ny, 0))); o.uw.push(d / ny); o.vw.push(d2 / ny); } return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r4(v)])); };
    const ix = s.xf.findIndex(x => Math.abs(x) < 1e-6); out.inflow = col(0); out.x0 = col(ix); out.ix = ix;
    // 고도 40 m (38, 42 m 칸의 평균), x = 0 옆 칸의 ⟨u⟩(y)
    const ks = [...s.zc.keys()].sort((a, b) => Math.abs(s.zc[a] - 40) - Math.abs(s.zc[b] - 40)).slice(0, 2); const uy = f => Array.from({ length: ny }, (_, j) => ks.reduce((a, k) => a + 0.25 * (f.u[id(ix, j, k)] + f.u[id(ix + 1, j, k)]), 0)); out.uy = r4(uy(m));
    if (r.half) { const a = uy(r.half), b = uy(m); out.uyh = [r4(a), r4(a.map((x, j) => 2 * b[j] - x))]; } // 평균 시간의 앞 절반과 뒤 절반
  }
}
else throw new Error(`모르는 kind: ${q.kind}`);
await T.close();
process.stdout.write(JSON.stringify(out, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v));
