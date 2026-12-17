// 지구본(정사영). 경도–위도 격자의 색과 등치선, 입자를 구면 위에 그린다. 끌면 돌아간다.
import { lut, css } from './colors.js';
import { trace, pin } from './contour.js';
const R = Math.PI / 180;
export class GlobeView {
  constructor(cv, view) {
    this.cv = cv; this.view = view; this.ctx = cv.getContext('2d'); this.off = document.createElement('canvas'); this.lon = view.lon0 ?? 120; this.lat = view.lat0 ?? 35; let d = null;
    cv.addEventListener('pointerdown', e => { d = [e.clientX, e.clientY, this.lon, this.lat]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (d) this.turn(d[2] - (e.clientX - d[0]) / this.r / R, d[3] + (e.clientY - d[1]) / this.r / R); }); for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { d = null; });
    cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key]; if (k) { e.preventDefault(); this.turn(this.lon + k[0], this.lat + k[1]); } });
  }
  turn(lon, lat) { this.lon = (lon % 360 + 360) % 360; this.lat = Math.max(-90, Math.min(90, lat)); this.map(); if (this.fr) this.draw(this.fr, this.o); }
  grid(g) { this.g = g; this.size(); }
  size() { const dpr = Math.min(devicePixelRatio || 1, 2), W = this.cv.parentElement.clientWidth; Object.assign(this, { W, dpr, r: Math.max(40, W / 2 - 3) }); this.cv.width = W * dpr; this.cv.height = W * dpr; this.cv.style.height = W + 'px'; this.off.width = this.off.height = W; this.im = null; this.map(); }
  /** 화소마다 경도·위도와 격자 보간 위치 */
  map() {
    if (!this.g) return; const { W, r, g } = this, n = W * W, I = this.I = new Int32Array(n).fill(-1), A = this.A = new Float32Array(n), K = this.K = new Int32Array(n), B = this.B = new Float32Array(n), s0 = Math.sin(this.lat * R), c0 = Math.cos(this.lat * R), { nx, nz, zc } = g;
    for (let q = 0, p = 0; q < W; q++) for (let x = 0; x < W; x++, p++) { const X = (x + 0.5 - W / 2) / r, Y = (W / 2 - q - 0.5) / r, h = X * X + Y * Y; if (h > 1) continue; const Z = Math.sqrt(1 - h), la = Math.asin(Y * c0 + Z * s0) / R, lo = ((this.lon + Math.atan2(X, Z * c0 - Y * s0) / R) % 360 + 360) % 360, f = lo / 360 * nx;
      I[p] = Math.floor(f) % nx; A[p] = f - Math.floor(f); let k = Math.min(Math.max(Math.floor((la - zc[0]) / (zc[nz - 1] - zc[0]) * (nz - 1)), 0), nz - 2); while (k > 0 && zc[k] > la) k--; while (k < nz - 2 && zc[k + 1] < la) k++; K[p] = k; B[p] = Math.min(Math.max((la - zc[k]) / (zc[k + 1] - zc[k]), 0), 1); }
  }
  at(f, p) { const i = this.I[p]; if (i < 0) return NaN; const { nx } = this.g, a = this.A[p], b = this.B[p], c = this.K[p] * nx, j = (i + 1) % nx; return (1 - b) * ((1 - a) * f[c + i] + a * f[c + j]) + b * ((1 - a) * f[c + nx + i] + a * f[c + nx + j]); }
  /** 보이는 쪽이면 화면 좌표 */
  xy(lon, lat) { const l = (lon - this.lon) * R, p = lat * R, s0 = Math.sin(this.lat * R), c0 = Math.cos(this.lat * R); if (Math.sin(p) * s0 + Math.cos(p) * c0 * Math.cos(l) < 0) return null; return [this.W / 2 + this.r * Math.cos(p) * Math.sin(l), this.W / 2 - this.r * (Math.sin(p) * c0 - Math.cos(p) * s0 * Math.cos(l))]; }
  line(P) { const { ctx } = this; let pen = false; for (const q of P) { const z = this.xy(...q); if (z) pen ? ctx.lineTo(...z) : ctx.moveTo(...z); pen = !!z; } }
  draw(fr, o) {
    if (!this.g || !o || this.W < 2) return; this.fr = fr; this.o = o; const { ctx, W, r, dpr } = this, f = fr.f[o.field.key]; if (!f) return; const L = lut(o.field.kind), im = this.im || (this.im = this.off.getContext('2d').createImageData(W, W)), D = im.data, div = o.field.kind !== 'seq';
    for (let p = 0, n = 0; p < W * W; p++, n += 4) { if (this.I[p] < 0) { D[n + 3] = 0; continue; } let v = this.at(f, p) / o.max; v = div ? (v + 1) * 128 + 0.5 : v * 255 + 0.5; const T = div ? 256 : 255, j = 3 * (v < 0 ? 0 : v > T ? T : v | 0); D[n] = L[j]; D[n + 1] = L[j + 1]; D[n + 2] = L[j + 2]; D[n + 3] = 255; }
    this.off.getContext('2d').putImageData(im, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, W); ctx.drawImage(this.off, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.arc(W / 2, W / 2, r, 0, 7); ctx.clip();
    ctx.beginPath(); ctx.strokeStyle = css('--chart-grid'); ctx.lineWidth = 1; const N = [...Array(73).keys()]; for (let a = 0; a < 360; a += 30) this.line(N.map(i => [a, -90 + i * 2.5])); for (const b of [-60, -30, 0, 30, 60]) this.line(N.map(i => [i * 5, b])); ctx.stroke();
    if (o.contour && fr.f[o.contour.key]) { const s = 4, n = Math.floor((W - 1) / s), V = new Float32Array((n + 1) ** 2), q = fr.f[o.contour.key]; for (let k = 0; k <= n; k++) for (let i = 0; i <= n; i++) V[k * (n + 1) + i] = Math.hypot(i * s - W / 2, k * s - W / 2) > 0.955 * r ? NaN : this.at(q, k * s * W + i * s) / o.contour.step; // 가장자리는 격자가 납작해져 긋지 않는다
      ctx.beginPath(); ctx.strokeStyle = css('--chart-line'); ctx.lineWidth = 1; trace(ctx, V, n, n, s, 0, 0); ctx.stroke(); }
    if (o.particles && fr.P) for (const tag of [0, 1]) { ctx.fillStyle = css(tag ? '--color-ink' : '--color-muted'); ctx.beginPath(); for (let i = 0; i < fr.P.length; i += 4) if (fr.P[i + 3] === tag) { const z = this.xy(fr.P[i], fr.P[i + 1]); if (z) ctx.rect(z[0] - 0.9, z[1] - 0.9, 1.8, 1.8); } ctx.fill(); }
    for (const q of o.pins || []) { const z = this.xy(q.x, q.z); if (z) pin(ctx, ...z, q.label); }
    ctx.restore(); ctx.beginPath(); ctx.arc(W / 2, W / 2, r, 0, 7); ctx.strokeStyle = css('--color-rule-2'); ctx.lineWidth = 1; ctx.stroke();
  }
}
