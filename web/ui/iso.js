// 어두운 바탕의 평행 투영 그림: 지면의 유선(계산된 수평 바람을 따라 이어 그린 선)과 건물 상자. 빌딩풍 탭이 쓴다.
// 지면은 평면이므로 화면으로 가는 변환이 아핀이다. 유선은 평면도 좌표의 보조 캔버스에 그린 뒤 그 변환으로 옮긴다. 끌거나 방향키로 돌린다.
// view: { wind: [u 이름, v 이름], unit (좌표 글자의 단위 길이 m), where(x, y, 값) (가리킨 곳의 글자), bar (자의 길이 m) }
import { lut, css } from './colors.js';
import { axisPx } from './view.js';

const YAW0 = -0.62, PITCH0 = 0.72, TOP = 120; // 처음 시점 [rad], 캔버스 높이를 정할 때 쓰는 건물 높이 [m]
const Q = 5, LIFE = [90, 240], STEP = 0.3; // 평면도 캔버스의 칸당 픽셀 수, 입자의 수명 (장면 수), 한 장면에 진행하는 모델 시간 [s]
export class IsoView {
  constructor(cv, view, tip) {
    Object.assign(this, { cv, view, tip, ctx: cv.getContext('2d'), yaw: YAW0, pitch: PITCH0, gc: document.createElement('canvas'), parts: [], still: matchMedia('(prefers-reduced-motion:reduce)').matches });
    let x0 = 0, y0 = 0, on = false; const turn = (a, b) => { this.yaw += a; this.pitch = Math.min(Math.PI / 2, Math.max(0.3, this.pitch + b)); if (this.still) this.render(); };
    cv.addEventListener('pointerdown', e => { on = true; x0 = e.clientX; y0 = e.clientY; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (on) { turn((e.clientX - x0) * 0.008, (e.clientY - y0) * 0.008); x0 = e.clientX; y0 = e.clientY; } else this.probe(e); });
    cv.addEventListener('pointerup', () => { on = false; }); cv.addEventListener('pointercancel', () => { on = false; }); cv.addEventListener('pointerleave', () => { if (this.tip) this.tip.hidden = true; });
    cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (k) { e.preventDefault(); turn(...k); } });
  }
  /** g: { nx, nz (y 방향 칸 수), xc, zc (셀 중심의 x, y [m], 균일 간격), boxes: [{ x0, x1, y0, y1, h }] } */
  grid(g) {
    this.g = g; const h = g.xc[1] - g.xc[0]; this.h = h; this.box = [g.xc[0] - h / 2, g.xc[g.nx - 1] + h / 2, g.zc[0] - h / 2, g.zc[g.nz - 1] + h / 2];
    this.gc.width = g.nx * Q; this.gc.height = g.nz * Q; this.parts = []; this.fr = null; this.size();
  }
  /** 캔버스의 높이는 처음 시점에서 바닥과 가장 높은 건물(TOP)이 폭에 꼭 맞게 들어가는 값으로 둔다 (돌려도, 건물을 바꿔도 변하지 않게) */
  size() {
    const dpr = Math.min(devicePixelRatio || 1, 2); this.W = this.cv.parentElement.clientWidth; let fit = this.W * 0.62;
    if (this.g) { const [x0, x1, y0, y1] = this.box, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, a = YAW0, b = PITCH0, ex = Math.abs(hx * Math.cos(a)) + Math.abs(hy * Math.sin(a)), ey = Math.sin(b) * (Math.abs(hx * Math.sin(a)) + Math.abs(hy * Math.cos(a))), pad = axisPx() * 1.2; fit = (2 * ey + TOP * Math.cos(b)) / (2 * ex) * (this.W - 2 * pad) + 2 * pad + axisPx() * 2; }
    this.HH = Math.round(Math.min(fit, innerHeight * 0.78)); this.cv.width = this.W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.dpr = dpr; if (this.still && this.fr) this.render(); }
  draw(fr, o) {
    const [ku, kv] = this.view.wind; if (!fr.f[ku] || !this.g) return;
    const fresh = this.fr?.f[ku] !== fr.f[ku]; this.fr = fr; this.o = o; const k = o.field.kind + css('--map-mid'); if (this.lk !== k) { this.lk = k; this.L = lut(o.field.kind); }
    if (this.still) { if (fresh || this.streaks !== o.arrows) this.trace(); this.render(); } else if (!this.raf) this.raf = requestAnimationFrame(() => this.tick());
  }
  /** 화면의 오른쪽·위 방향 (모델 좌표의 단위 벡터)과 축척 [px/m], 영역 중심이 놓일 화면 위치 */
  cam() {
    const { yaw: a, pitch: b } = this, [x0, x1, y0, y1] = this.box, r = [Math.cos(a), Math.sin(a)], u = [-Math.sin(b) * Math.sin(a), Math.sin(b) * Math.cos(a), Math.cos(b)];
    const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, top = Math.max(0, ...this.g.boxes.map(q => q.h)), ex = Math.abs(hx * r[0]) + Math.abs(hy * r[1]), ey = Math.abs(hx * u[0]) + Math.abs(hy * u[1]);
    const pad = axisPx() * 1.2, low = axisPx() * 2, s = Math.min((this.W - 2 * pad) / (2 * ex), (this.HH - 2 * pad - low) / (2 * ey + top * u[2])); // low: 아래에 자와 글자를 둘 자리
    return { r, u, s, cx: this.W / 2, cy: (this.HH - low) / 2 + s * top * u[2] / 2, mx: (x0 + x1) / 2, my: (y0 + y1) / 2 };
  }
  to(c, x, y, z = 0) { return [c.cx + c.s * ((x - c.mx) * c.r[0] + (y - c.my) * c.r[1]), c.cy - c.s * ((x - c.mx) * c.u[0] + (y - c.my) * c.u[1] + z * c.u[2])]; }
  /** 셀 중심 값의 쌍선형 보간 (영역 밖은 null) */
  at(f, x, y) {
    const { nx, nz } = this.g, [x0, , y0] = this.box, fx = (x - x0) / this.h - 0.5, fy = (y - y0) / this.h - 0.5; if (fx < -0.5 || fy < -0.5 || fx > nx - 0.5 || fy > nz - 0.5) return null;
    const i = Math.min(Math.max(Math.floor(fx), 0), nx - 2), j = Math.min(Math.max(Math.floor(fy), 0), nz - 2), a = Math.min(Math.max(fx - i, 0), 1), b = Math.min(Math.max(fy - j, 0), 1), c = i + nx * j;
    return (1 - b) * ((1 - a) * f[c] + a * f[c + 1]) + b * ((1 - a) * f[c + nx] + a * f[c + nx + 1]);
  }
  inside(x, y) { return this.g.boxes.some(q => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1); }
  color(v) { const L = this.L, n = L.length / 3, j = 3 * Math.min(n - 1, Math.max(0, Math.round(v / this.o.max * (n - 1)))); return `rgb(${L[j]},${L[j + 1]},${L[j + 2]})`; }
  seed(p) { const [x0, x1, y0, y1] = this.box; do { p.x = x0 + Math.random() * (x1 - x0); p.y = y0 + Math.random() * (y1 - y0); } while (this.inside(p.x, p.y)); p.age = 0; p.life = LIFE[0] + Math.random() * (LIFE[1] - LIFE[0]); return p; }
  /** 입자를 n 장면만큼 옮기며 유선을 평면도 캔버스에 긋는다 */
  advect(n) {
    const g = this.gc.getContext('2d'), [ku, kv] = this.view.wind, f = this.fr.f, F = f[this.o.field.key], [x0, , y0] = this.box, m = Q / this.h, want = Math.round(this.g.nx * this.g.nz / 5);
    while (this.parts.length < want) { const p = this.seed({}); p.age = Math.random() * p.life; this.parts.push(p); }
    g.lineWidth = 1.25; g.lineCap = 'round';
    for (let q = 0; q < n; q++) for (const p of this.parts) {
      const u = this.at(f[ku], p.x, p.y), v = this.at(f[kv], p.x, p.y); if (u == null || ++p.age > p.life) { this.seed(p); continue; }
      const x = p.x + u * STEP, y = p.y + v * STEP; if (this.inside(x, y) || Math.hypot(u, v) < 1e-3) { this.seed(p); continue; }
      g.strokeStyle = this.color(this.at(F, p.x, p.y) ?? 0); g.globalAlpha = Math.min(1, p.age / 12, (p.life - p.age) / 12);
      g.beginPath(); g.moveTo((p.x - x0) * m, (p.y - y0) * m); g.lineTo((x - x0) * m, (y - y0) * m); g.stroke(); p.x = x; p.y = y;
    }
    g.globalAlpha = 1;
  }
  fade(k) { const g = this.gc.getContext('2d'); g.globalCompositeOperation = 'destination-in'; g.fillStyle = `rgba(0,0,0,${k})`; g.fillRect(0, 0, this.gc.width, this.gc.height); g.globalCompositeOperation = 'source-over'; }
  /** 움직임을 줄이는 설정: 한 번에 긴 유선을 그린 정지 그림 */
  trace() { this.streaks = this.o.arrows; this.gc.getContext('2d').clearRect(0, 0, this.gc.width, this.gc.height); this.parts = []; if (this.o.arrows) this.advect(LIFE[0]); }
  tick() {
    this.raf = 0; if (!this.cv.isConnected || !this.fr) return;
    this.fade(0.955); if (this.o.arrows) this.advect(1);
    this.render(); this.raf = requestAnimationFrame(() => this.tick());
  }
  render() {
    const { ctx, dpr, g } = this, c = this.cam(), [x0, x1, y0, y1] = this.box, P = (x, y, z) => this.to(c, x, y, z), poly = (pts, fill, line) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (line) { ctx.strokeStyle = line; ctx.stroke(); } };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = css('--iso-sky'); ctx.fillRect(0, 0, this.W, this.HH); ctx.lineWidth = 1; ctx.lineJoin = 'round';
    poly([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], css('--iso-ground'), css('--iso-rule'));
    // 유선: 평면도 캔버스의 픽셀 (i, j) → 모델 (x0 + i/m, y0 + j/m) → 화면
    const m = Q / this.h, o = P(x0, y0), k = c.s / m; ctx.setTransform(dpr * k * c.r[0], -dpr * k * c.u[0], dpr * k * c.r[1], -dpr * k * c.u[1], dpr * o[0], dpr * o[1]); ctx.drawImage(this.gc, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 건물: 먼 것부터. 보이는 면은 지붕과, 바깥 법선이 보는 쪽을 향한 옆면 둘
    const b = this.pitch, a = this.yaw, f = [-Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a), -Math.sin(b)], depth = q => f[0] * (q.x0 + q.x1) / 2 + f[1] * (q.y0 + q.y1) / 2 + f[2] * q.h / 2;
    const side = [css('--iso-wall-1'), css('--iso-wall-2')], edge = css('--iso-edge');
    for (const q of [...g.boxes].sort((p, r) => depth(r) - depth(p))) {
      const xs = f[0] > 0 ? q.x0 : q.x1, ys = f[1] > 0 ? q.y0 : q.y1; // 보는 쪽을 향한 x면과 y면
      if (Math.abs(f[1]) > 1e-3) poly([P(q.x0, ys, 0), P(q.x1, ys, 0), P(q.x1, ys, q.h), P(q.x0, ys, q.h)], side[0], edge);
      if (Math.abs(f[0]) > 1e-3) poly([P(xs, q.y0, 0), P(xs, q.y1, 0), P(xs, q.y1, q.h), P(xs, q.y0, q.h)], side[1], edge);
      poly([P(q.x0, q.y0, q.h), P(q.x1, q.y0, q.h), P(q.x1, q.y1, q.h), P(q.x0, q.y1, q.h)], css('--iso-roof'), edge);
    }
    // 길이를 나타내는 자 (x 방향, 영역의 앞쪽 모서리 밖)
    const L = this.view.bar, px = axisPx(), ya = f[1] > 0 ? y0 : y1, s0 = P(x1 - L, ya), s1 = P(x1, ya), dn = px * 0.6;
    ctx.strokeStyle = ctx.fillStyle = css('--iso-ink'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(s0[0], s0[1] + dn); ctx.lineTo(s1[0], s1[1] + dn); ctx.stroke();
    ctx.font = `${px}px ${css('--font-num')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(`${L} m`, (s0[0] + s1[0]) / 2, Math.max(s0[1], s1[1]) + dn + 6);
    if (this.fr?.tag) { ctx.font = `600 ${px * 1.15}px ${css('--font-body')}`; ctx.textAlign = 'left'; ctx.fillText(this.fr.tag, px * 0.9, px * 0.9); } // 지금 보이는 바람의 종류 (작업자가 장면에 적는다. 예: 평균 바람, 순간 바람)
  }
  /** 화면의 점 → 지면의 (x, y) */
  ground(sx, sy) { const c = this.cam(), X = (sx - c.cx) / c.s, Y = -(sy - c.cy) / c.s, det = c.r[0] * c.u[1] - c.r[1] * c.u[0]; if (Math.abs(det) < 1e-6) return null; return [c.mx + (X * c.u[1] - Y * c.r[1]) / det, c.my + (Y * c.r[0] - X * c.u[0]) / det]; }
  probe(e) {
    if (!this.tip || !this.fr || !this.o) return; const r = this.cv.getBoundingClientRect(), p = this.ground(e.clientX - r.left, e.clientY - r.top), v = p && !this.inside(...p) ? this.at(this.fr.f[this.o.field.key], ...p) : null;
    if (v == null) { this.tip.hidden = true; return; }
    this.tip.hidden = false; this.tip.textContent = this.view.where(p[0], p[1], v); this.tip.style.left = `${e.clientX - r.left + 14}px`; this.tip.style.top = `${e.clientY - r.top + 14}px`;
  }
}
