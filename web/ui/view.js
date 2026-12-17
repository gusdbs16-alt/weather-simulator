// 연직 단면 그리기: 색 필드, 등치선, 바람 화살표, 입자, 지점 값 읽기
import { lut, css } from './colors.js';
const ML = 44, MB = 34, MT = 8, MR = 10;
export const nice = (span, n) => { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= r); };
export const fmt = v => !Number.isFinite(v) ? '–' : v === 0 ? '0' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toPrecision(2);

export class SectionView {
  constructor(cv, view, tip) { this.cv = cv; this.view = view; this.tip = tip; this.ctx = cv.getContext('2d'); this.off = document.createElement('canvas');
    cv.addEventListener('pointermove', e => this.probe(e)); cv.addEventListener('pointerleave', () => { tip.hidden = true; }); }
  grid(g) { this.g = g; this.size(); }
  size() {
    const { x, z, unit, mirror } = this.view, dpr = Math.min(devicePixelRatio || 1, 2), W = this.cv.parentElement.clientWidth;
    const x0 = mirror ? -x[1] : x[0], x1 = x[1], pw = Math.max(120, W - ML - MR), ph = Math.round(pw * (z[1] - z[0]) / (x1 - x0));
    Object.assign(this, { W, HH: ph + MT + MB, pw, ph, x0, x1, dpr });
    this.cv.width = W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.off.width = pw; this.off.height = ph;
    if (!this.g) return;
    const { nx, nz, xc, zc } = this.g; // 화소마다 격자 보간 위치를 미리 계산
    const map = (n, at, c, m) => { const I = new Int32Array(n), F = new Float32Array(n); for (let q = 0; q < n; q++) { const v = at(q); let i = 0; while (i < m - 2 && c[i + 1] < v) i++; I[q] = i; F[q] = Math.min(Math.max((v - c[i]) / (c[i + 1] - c[i]), 0), 1); } return [I, F]; };
    this.mx = map(pw, q => Math.abs(x0 + (q + 0.5) / pw * (x1 - x0)) * unit, xc, nx);
    this.mz = map(ph, q => (z[1] - (q + 0.5) / ph * (z[1] - z[0])) * unit, zc, nz);
    this.sgn = Int8Array.from({ length: pw }, (_, q) => x0 + (q + 0.5) / pw * (x1 - x0) < 0 ? -1 : 1);
  }
  px(x) { return ML + (x / this.view.unit - this.x0) / (this.x1 - this.x0) * this.pw; }
  pz(z) { return MT + (1 - (z / this.view.unit - this.view.z[0]) / (this.view.z[1] - this.view.z[0])) * this.ph; }
  at(f, qx, qz, odd) { const { nx } = this.g, i = this.mx[0][qx], a = this.mx[1][qx], k = this.mz[0][qz], b = this.mz[1][qz], c = k * nx + i; const v = (1 - b) * ((1 - a) * f[c] + a * f[c + 1]) + b * ((1 - a) * f[c + nx] + a * f[c + nx + 1]); return odd ? v * this.sgn[qx] : v; }

  draw(fr, o) {
    if (!this.g) return; this.fr = fr; this.o = o;
    const { ctx, pw, ph, dpr } = this, f = fr.f[o.field.key]; if (!f) return;
    const key = o.field.kind + css('--map-mid'); if (this.lk !== key) { this.l = lut(o.field.kind); this.lk = key; }
    const L = this.l, im = this.im && this.im.width === pw && this.im.height === ph ? this.im : (this.im = this.off.getContext('2d').createImageData(pw, ph)), D = im.data, div = o.field.kind !== 'seq', m = o.max;
    const odd = this.view.mirror && o.field.odd;
    for (let q = 0, n = 0; q < ph; q++) for (let x = 0; x < pw; x++, n += 4) {
      let v = this.at(f, x, q, odd) / m; v = div ? (v + 1) * 128 : v * 255;
      const j = 3 * (v < 0 ? 0 : v > (div ? 256 : 255) ? (div ? 256 : 255) : v | 0); D[n] = L[j]; D[n + 1] = L[j + 1]; D[n + 2] = L[j + 2]; D[n + 3] = 255;
    }
    this.off.getContext('2d').putImageData(im, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, this.W, this.HH);
    ctx.drawImage(this.off, ML, MT, pw, ph);
    ctx.save(); ctx.beginPath(); ctx.rect(ML, MT, pw, ph); ctx.clip();
    if (o.contour) this.contour(fr.f[o.contour.key], o.contour.step);
    if (o.particles) this.dots(fr.P);
    if (o.arrows) this.arrows(fr.f.u, fr.f.w, o.vscale);
    ctx.restore(); this.axes();
  }
  contour(f, step) { // 이동 사각형, 값 단위로 고정 간격
    if (!f) return; const { ctx, pw, ph } = this, s = 4, nx = Math.floor((pw - 1) / s), nz = Math.floor((ph - 1) / s);
    const V = new Float32Array((nx + 1) * (nz + 1)); for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) V[k * (nx + 1) + i] = this.at(f, i * s, k * s) / step;
    ctx.beginPath(); ctx.strokeStyle = css('--color-ink'); ctx.globalAlpha = 0.55; ctx.lineWidth = 0.8;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const c = k * (nx + 1) + i, q = [V[c], V[c + 1], V[c + nx + 2], V[c + nx + 1]], lo = Math.min(...q), hi = Math.max(...q);
      for (let l = Math.ceil(lo - 0.5) + 0.5; l < hi; l++) { // …, -1.5, -0.5, 0.5, … 배
        const pts = []; for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if ((a < l) !== (b < l)) { const t = (l - a) / (b - a), P = [[i + t, k], [i + 1, k + t], [i + 1 - t, k + 1], [i, k + 1 - t]][e]; pts.push(P); } }
        for (let j = 0; j + 1 < pts.length; j += 2) { ctx.moveTo(ML + pts[j][0] * s, MT + pts[j][1] * s); ctx.lineTo(ML + pts[j + 1][0] * s, MT + pts[j + 1][1] * s); }
      }
    }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  dots(P) {
    const { ctx } = this, mir = this.view.mirror;
    for (const [tag, col] of [[0, css('--color-muted')], [1, css('--color-ink')]]) { ctx.fillStyle = col; ctx.globalAlpha = tag ? 0.85 : 0.5; ctx.beginPath();
      for (let i = 0; i < P.length; i += 4) if (P[i + 3] === tag) { const x = mir && i % 8 ? -P[i] : P[i]; ctx.rect(this.px(x) - 0.8, this.pz(P[i + 1]) - 0.8, 1.7, 1.7); } ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  arrows(u, w, vs) {
    const { ctx, pw, ph } = this, s = 26; ctx.strokeStyle = css('--color-ink'); ctx.lineWidth = 1.1; ctx.globalAlpha = 0.8; ctx.beginPath();
    for (let z = s / 2 | 0; z < ph; z += s) for (let x = s / 2 | 0; x < pw; x += s) {
      const a = this.at(u, x, z, this.view.mirror), b = this.at(w, x, z), sp = Math.hypot(a, b), L = Math.min(sp / vs, 1.6) * s * 0.9; if (L < 2) continue;
      const cx = a / sp, cy = -b / sp, X = ML + x - cx * L / 2, Y = MT + z - cy * L / 2, ex = X + cx * L, ey = Y + cy * L, h = Math.min(5, L * 0.45);
      ctx.moveTo(X, Y); ctx.lineTo(ex, ey); ctx.moveTo(ex - h * (cx - cy * 0.6), ey - h * (cy + cx * 0.6)); ctx.lineTo(ex, ey); ctx.lineTo(ex - h * (cx + cy * 0.6), ey - h * (cy - cx * 0.6));
    }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  axes() {
    const { ctx, pw, ph, x0, x1 } = this, z = this.view.z; ctx.font = `12px ${css('--font-num')}`; ctx.fillStyle = css('--color-muted'); ctx.strokeStyle = css('--color-rule'); ctx.lineWidth = 1; ctx.strokeRect(ML, MT, pw, ph);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; const sx = nice(x1 - x0, pw / 70), sz = nice(z[1] - z[0], Math.max(ph / 45, 2));
    for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + 1e-9; v += sx) { const X = this.px(v * this.view.unit); ctx.fillText(+Math.abs(v).toFixed(2), X, MT + ph + 5); }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; for (let v = z[0]; v <= z[1] + 1e-9; v += sz) ctx.fillText(+v.toFixed(2), ML - 6, this.pz(v * this.view.unit));
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(this.view.mirror ? '중심축에서의 거리 (km)' : '수평 거리 (km)', ML + pw / 2, this.HH);
    ctx.save(); ctx.translate(11, MT + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'middle'; ctx.fillText('고도 (km)', 0, 0); ctx.restore();
  }
  probe(e) {
    if (!this.fr) return; const b = this.cv.getBoundingClientRect(), x = Math.floor(e.clientX - b.left - ML), y = Math.floor(e.clientY - b.top - MT);
    if (x < 0 || y < 0 || x >= this.pw || y >= this.ph) { this.tip.hidden = true; return; }
    const { field } = this.o, f = this.fr.f, X = this.x0 + x / this.pw * (this.x1 - this.x0), Z = this.view.z[1] - y / this.ph * (this.view.z[1] - this.view.z[0]);
    this.tip.hidden = false; this.tip.innerHTML = `${Math.abs(X).toFixed(1)} km, 고도 ${Z.toFixed(2)} km<br>${field.label} <b>${fmt(this.at(f[field.key], x, y, this.view.mirror && field.odd) * (field.scale || 1))} ${field.unit}</b><br>u ${fmt(this.at(f.u, x, y, this.view.mirror))}, w ${fmt(this.at(f.w, x, y))} m/s`;
    this.tip.style.left = Math.min(x + ML + 14, this.W - 190) + 'px'; this.tip.style.top = Math.max(y - 20, 0) + 'px';
  }
}

/** 축대칭 흐름을 따라 움직이는 공기 입자를 비스듬히 본 그림. 방위각도 계산된 접선풍으로 적분한 값 */
export class SwirlView {
  constructor(cv, view) { this.cv = cv; this.view = view; this.ctx = cv.getContext('2d'); this.prev = []; }
  grid() { this.prev = []; this.size(); }
  size() { const dpr = Math.min(devicePixelRatio || 1, 2); this.W = this.cv.parentElement.clientWidth; this.HH = this.W - ML - MR + MT + MB; this.cv.width = this.W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.dpr = dpr; }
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
