// 연직 단면이나 지도 그리기: 색 필드, 등치선, 바람 화살표, 입자, 지점 값 읽기
// view: {x, z, unit, mirror?, wrap?(동서로 이어짐), vec?, xlabel?, zlabel?, xtick?, ztick?, marks?(고·저 표시), bare?(축 없이)}
import { lut, css } from './colors.js';
import { trace, extremes, pin } from './contour.js';
const MB = 34, MT = 8;
export const nice = (span, n) => { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= r); };
export const fmt = v => !Number.isFinite(v) ? '–' : v === 0 ? '0' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toPrecision(2);

export class SectionView {
  constructor(cv, view, tip) { this.cv = cv; this.view = view; this.tip = tip; this.ctx = cv.getContext('2d'); this.off = document.createElement('canvas'); this.ML = view.bare ? 0 : 44; this.MR = view.bare ? 0 : 10; this.MT = view.bare ? 0 : MT; this.MB = view.bare ? 0 : MB; if (!tip) return;
    cv.addEventListener('pointermove', e => this.probe(e)); cv.addEventListener('pointerleave', () => { tip.hidden = true; }); }
  grid(g) { this.g = g; this.size(); }
  size() {
    const { ML, MR, MT, MB } = this, { x, z, unit, mirror, wrap } = this.view, dpr = Math.min(devicePixelRatio || 1, 2), W = this.cv.parentElement.clientWidth;
    const x0 = mirror ? -x[1] : x[0], x1 = x[1], pw = Math.max(120, W - ML - MR), ph = Math.round(pw * (z[1] - z[0]) / (x1 - x0));
    Object.assign(this, { W, HH: ph + MT + MB, pw, ph, x0, x1, dpr });
    this.cv.width = W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.off.width = pw; this.off.height = ph;
    if (!this.g) return;
    const { nx, nz, xc, zc } = this.g; // 화소마다 격자 보간 위치를 미리 계산
    const map = (n, at, c, m, per) => { const I = new Int32Array(n), F = new Float32Array(n), J = new Int32Array(n); for (let q = 0; q < n; q++) { const v = at(q); let i = 0; while (i < m - 2 && c[i + 1] < v) i++; I[q] = i; J[q] = i + 1; F[q] = Math.min(Math.max((v - c[i]) / (c[i + 1] - c[i]), 0), 1);
      if (per && v >= c[m - 1]) { I[q] = m - 1; J[q] = 0; F[q] = (v - c[m - 1]) / (per - c[m - 1]); } } return [I, F, J]; };
    this.mx = map(pw, q => Math.abs(x0 + (q + 0.5) / pw * (x1 - x0)) * unit, xc, nx, wrap);
    this.mz = map(ph, q => (z[1] - (q + 0.5) / ph * (z[1] - z[0])) * unit, zc, nz);
    this.sgn = Int8Array.from({ length: pw }, (_, q) => x0 + (q + 0.5) / pw * (x1 - x0) < 0 ? -1 : 1);
  }
  px(x) { return this.ML + (x / this.view.unit - this.x0) / (this.x1 - this.x0) * this.pw; }
  pz(z) { return this.MT + (1 - (z / this.view.unit - this.view.z[0]) / (this.view.z[1] - this.view.z[0])) * this.ph; }
  at(f, qx, qz, odd) { const { nx } = this.g, i = this.mx[0][qx], a = this.mx[1][qx], k = this.mz[0][qz], b = this.mz[1][qz], c = k * nx, j = this.mx[2][qx]; const v = (1 - b) * ((1 - a) * f[c + i] + a * f[c + j]) + b * ((1 - a) * f[c + nx + i] + a * f[c + nx + j]); return odd ? v * this.sgn[qx] : v; }

  draw(fr, o) {
    if (!this.g) return; this.fr = fr; this.o = o;
    const { ctx, pw, ph, dpr, ML, MT } = this, f = fr.f[o.field.key]; if (!f) return;
    const key = o.field.kind + css('--map-mid'); if (this.lk !== key) { this.l = lut(o.field.kind); this.lk = key; }
    const L = this.l, im = this.im && this.im.width === pw && this.im.height === ph ? this.im : (this.im = this.off.getContext('2d').createImageData(pw, ph)), D = im.data, div = o.field.kind !== 'seq', m = o.max;
    const odd = this.view.mirror && o.field.odd;
    for (let q = 0, n = 0; q < ph; q++) for (let x = 0; x < pw; x++, n += 4) {
      let v = this.at(f, x, q, odd) / m; v = div ? (v + 1) * 128 + 0.5 : v * 255 + 0.5;
      const j = 3 * (v < 0 ? 0 : v > (div ? 256 : 255) ? (div ? 256 : 255) : v | 0); D[n] = L[j]; D[n + 1] = L[j + 1]; D[n + 2] = L[j + 2]; D[n + 3] = 255;
    }
    this.off.getContext('2d').putImageData(im, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, this.W, this.HH);
    ctx.drawImage(this.off, ML, MT, pw, ph);
    ctx.save(); ctx.beginPath(); ctx.rect(ML, MT, pw, ph); ctx.clip();
    if (o.contour) this.contour(fr.f[o.contour.key], o.contour.step);
    if (o.particles) this.dots(fr.P);
    if (o.arrows) { const [a, b] = this.view.vec || ['u', 'w']; this.arrows(fr.f[a], fr.f[b], o.vscale); }
    if (this.view.marks && o.contour) this.marks(fr.f[o.contour.key], o.contour.step);
    for (const q of o.pins || []) pin(ctx, this.px(q.x * this.view.unit), this.pz(q.z * this.view.unit), q.label);
    ctx.restore(); if (!this.view.bare) this.axes();
  }
  contour(f, step) {
    if (!f) return; const { ctx, pw, ph, ML, MT } = this, s = 4, nx = Math.ceil((pw - 1) / s), nz = Math.ceil((ph - 1) / s);
    const V = new Float32Array((nx + 1) * (nz + 1)); for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) V[k * (nx + 1) + i] = this.at(f, Math.min(i * s, pw - 1), Math.min(k * s, ph - 1)) / step;
    ctx.beginPath(); ctx.strokeStyle = css('--chart-line'); ctx.lineWidth = this.view.marks ? 1.1 : 0.8; trace(ctx, V, nx, nz, s, ML, MT); ctx.stroke();
  }
  marks(f, step) { // 일기도처럼 고기압은 파랑 '고', 저기압은 빨강 '저'
    if (!f) return; const { ctx, g, pw, ph, ML, MT } = this; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.strokeStyle = css('--color-paper');
    for (const q of extremes(f, g.nx, g.nz, 0.75 * step)) { const X = this.px(g.xc[q.i]), Z = this.pz(g.zc[q.k]); if (X < ML + 14 || X > ML + pw - 14 || Z < MT + 16 || Z > MT + ph - 26) continue;
      ctx.font = `700 22px ${css('--font-body')}`; ctx.lineWidth = 4; ctx.fillStyle = css(q.high ? '--chart-high' : '--chart-low'); const c = q.high ? '고' : '저'; ctx.strokeText(c, X, Z); ctx.fillText(c, X, Z);
      ctx.font = `12px ${css('--font-num')}`; ctx.lineWidth = 3; const n = `${q.v > 0 ? '+' : '−'}${Math.abs(q.v).toFixed(0)}`; ctx.strokeText(n, X, Z + 19); ctx.fillText(n, X, Z + 19); }
  }
  dots(P) {
    const { ctx } = this, mir = this.view.mirror;
    for (const [tag, col] of [[0, css('--color-muted')], [1, css('--color-ink')]]) { ctx.fillStyle = col; ctx.globalAlpha = tag ? 0.85 : 0.5; ctx.beginPath();
      for (let i = 0; i < P.length; i += 4) if (P[i + 3] === tag) { const x = mir && i % 8 ? -P[i] : P[i]; ctx.rect(this.px(x) - 0.8, this.pz(P[i + 1]) - 0.8, 1.7, 1.7); } ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  arrows(u, w, vs) {
    const { ctx, pw, ph, ML, MT } = this, s = this.view.gap || 26; ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.1; ctx.globalAlpha = 0.8; ctx.beginPath();
    for (let z = s / 2 | 0; z < ph; z += s) for (let x = s / 2 | 0; x < pw; x += s) {
      const a = this.at(u, x, z, this.view.mirror), b = this.at(w, x, z), sp = Math.hypot(a, b), L = Math.min(sp / vs, 1.6) * s * 0.9; if (L < 2) continue;
      const cx = a / sp, cy = -b / sp, X = ML + x - cx * L / 2, Y = MT + z - cy * L / 2, ex = X + cx * L, ey = Y + cy * L, h = Math.min(5, L * 0.45);
      ctx.moveTo(X, Y); ctx.lineTo(ex, ey); ctx.moveTo(ex - h * (cx - cy * 0.6), ey - h * (cy + cx * 0.6)); ctx.lineTo(ex, ey); ctx.lineTo(ex - h * (cx + cy * 0.6), ey - h * (cy - cx * 0.6));
    }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  axes() {
    const { ctx, pw, ph, x0, x1, ML, MT } = this, v0 = this.view, z = v0.z; ctx.font = `12px ${css('--font-num')}`; ctx.fillStyle = css('--color-muted'); ctx.strokeStyle = css('--color-rule-2'); ctx.lineWidth = 1; ctx.strokeRect(ML + 0.5, MT + 0.5, pw - 1, ph - 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; const sx = v0.xstep || nice(x1 - x0, pw / 70), sz = v0.zstep || nice(z[1] - z[0], Math.max(ph / 45, 2)), tx = v0.xtick || (v => +Math.abs(v).toFixed(2)), tz = v0.ztick || (v => +v.toFixed(2));
    for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + 1e-9; v += sx) ctx.fillText(tx(v), this.px(v * v0.unit), MT + ph + 5);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; for (let v = Math.ceil(z[0] / sz) * sz; v <= z[1] + 1e-9; v += sz) ctx.fillText(tz(v), ML - 6, this.pz(v * v0.unit));
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(v0.xlabel || (v0.mirror ? '중심축에서의 거리 (km)' : '수평 거리 (km)'), ML + pw / 2, this.HH);
    const zl = v0.zlabel ?? '고도 (km)'; if (zl) { ctx.save(); ctx.translate(11, MT + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'middle'; ctx.fillText(zl, 0, 0); ctx.restore(); }
  }
  probe(e) {
    if (!this.fr) return; const b = this.cv.getBoundingClientRect(), x = Math.floor(e.clientX - b.left - this.ML), y = Math.floor(e.clientY - b.top - this.MT);
    if (x < 0 || y < 0 || x >= this.pw || y >= this.ph) { this.tip.hidden = true; return; }
    const { field } = this.o, f = this.fr.f, X = this.x0 + x / this.pw * (this.x1 - this.x0), Z = this.view.z[1] - y / this.ph * (this.view.z[1] - this.view.z[0]);
    this.tip.hidden = false; const [a, c] = this.view.vec || ['u', 'w']; this.tip.innerHTML = `${this.view.where ? this.view.where(X, Z) : `${Math.abs(X).toFixed(1)} km, 고도 ${Z.toFixed(2)} km`}<br>${field.label} <b>${fmt(this.at(f[field.key], x, y, this.view.mirror && field.odd) * (field.scale || 1))} ${field.unit}</b><br>${a} ${fmt(this.at(f[a], x, y, this.view.mirror))}, ${c} ${fmt(this.at(f[c], x, y))} m/s`;
    this.tip.style.left = Math.min(x + this.ML + 14, this.W - 190) + 'px'; this.tip.style.top = Math.max(y - 20, 0) + 'px';
  }
}

/** 축대칭 흐름을 따라 움직이는 공기 입자를 비스듬히 본 그림. 방위각도 계산된 접선풍으로 적분한 값 */
export class SwirlView {
  constructor(cv, view) { this.cv = cv; this.view = view; this.ctx = cv.getContext('2d'); this.prev = []; }
  grid() { this.prev = []; this.size(); }
  size() { const dpr = Math.min(devicePixelRatio || 1, 2); this.W = this.cv.parentElement.clientWidth; this.HH = this.W - 54 + MT + MB; this.cv.width = this.W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.dpr = dpr; }
  draw(fr) {
    const { ctx, W, HH, dpr } = this, u = this.view.unit, R = this.view.x[1] * 1.05, ph = HH - MT - MB, sc = W / 2 / R / 1.04, tilt = 0.28, zs = ph * 0.86 / this.view.z[1], y0 = MT + ph * 0.97;
    const P = fr.P, q = new Float32Array(P.length / 4 * 3);
    for (let i = 0, j = 0; i < P.length; i += 4, j += 3) { const r = P[i] / u, a = P[i + 2]; q[j] = W / 2 + r * Math.cos(a) * sc; q[j + 1] = y0 - P[i + 1] / u * zs + r * Math.sin(a) * sc * tilt; q[j + 2] = r > R ? NaN : Math.sin(a) * r / R; }
    if (fr.t !== this.lt) { this.prev.push(q); if (this.prev.length > 7) this.prev.shift(); this.lt = fr.t; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, HH); ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1;
    for (const r of [1, 2, 3, 4, 5]) { ctx.beginPath(); ctx.ellipse(W / 2, y0, r * sc, r * sc * tilt, 0, 0, 2 * Math.PI); ctx.stroke(); }
    ctx.lineWidth = 1.3; ctx.lineCap = 'round'; const col = [css('--color-muted'), css('--series-1')], H = this.prev;
    for (const front of [0, 1]) for (const tag of [0, 1]) { ctx.strokeStyle = col[tag]; ctx.globalAlpha = (front ? 0.9 : 0.4) * (tag ? 1 : 0.6); ctx.beginPath();
      for (let j = 0, i = 3; j < q.length; j += 3, i += 4) { if (P[i] !== tag || !(Number.isFinite(q[j + 2])) || (q[j + 2] > 0) !== !!front) continue;
        ctx.moveTo(q[j], q[j + 1]); ctx.lineTo(q[j] + 0.1, q[j + 1]); let x = q[j], y = q[j + 1];
        for (let h = H.length - 2; h >= 0; h--) { const X = H[h][j], Y = H[h][j + 1]; if (Math.hypot(X - x, Y - y) > 40) break; ctx.lineTo(X, Y); x = X; y = Y; } }
      ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.fillStyle = css('--color-muted'); ctx.font = `12px ${css('--font-num')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText('바닥 원의 간격 1 km', W / 2, HH);
  }
}
