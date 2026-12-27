// 연직 단면이나 지도 그리기: 색 필드, 등치선, 바람 화살표, 입자, 지점 값 읽기
// view: {x, z, unit, mirror?, wrap?(동서로 이어짐), vec?, xlabel?, zlabel?, xstep?, zstep?, marks?(고·저 표시), bare?(축 없이), ratio?(세로/가로, 시간–경도 단면), shore?(지면 띠: x < 0 바다, x > 0 육지), xt?/zt?([[값, 글자], …]: 정해진 눈금, 위경도 등), dom?([x0, x1]: 계산 영역의 경계에 선을 긋는다. 영역 밖은 값을 NaN으로 주면 비워진다), geo?({land, coast}: 실제 육지 다각형과 해안선, [x, z, x, z, …] (view 단위)), hole?(값이 없는 칸을 옅은 색으로 칠한다)}
// 격자 g에 ground(xc마다 지면 고도)가 있으면 그 아래를 지면으로 칠한다. blocks([{x0, x1, h}, …], 격자 단위)가 있으면 그 직사각형을 건물로 칠한다
import { lut, css } from './colors.js';
import { trace, extremes, pin } from './contour.js';
export const axisPx = () => parseFloat(css('--text-axis')); // 그림의 축 글자 크기 (px)
export const chartPx = () => axisPx() - 2; // 아래 시계열 그래프의 축 이름과 눈금 글자 크기 (px): 큰 그림보다 2 px 작게
export const nice = (span, n) => { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= r); };
export const fmt = v => !Number.isFinite(v) ? '–' : v === 0 ? '0' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(1) : Math.abs(v) >= 0.1 ? v.toFixed(2) : v.toPrecision(2);

export class SectionView {
  constructor(cv, view, tip) { this.cv = cv; this.view = view; this.tip = tip; this.ctx = cv.getContext('2d'); this.off = document.createElement('canvas'); this.ML = view.bare ? 0 : 84; this.MR = view.bare ? 0 : 10; this.MT = this.MB = 0; if (!tip) return;
    cv.addEventListener('pointermove', e => this.probe(e)); cv.addEventListener('pointerleave', () => { tip.hidden = true; }); }
  grid(g) { this.g = g; this.size(); }
  size() {
    if (!this.view.bare) { const FS = this.FS = axisPx(); this.MT = Math.ceil(0.6 * FS); this.MB = Math.ceil(2.4 * FS + 8); }
    const { MT, MB } = this, { x, z, unit, mirror, wrap } = this.view, dpr = Math.min(devicePixelRatio || 1, 2), W = this.cv.parentElement.clientWidth;
    const x0 = mirror ? -x[1] : x[0], x1 = x[1]; let pw, ph;
    for (let n = 0; n < 2; n++) { pw = Math.max(120, W - this.ML - this.MR); ph = Math.round(pw * (this.view.ratio || (z[1] - z[0]) / (x1 - x0))); Object.assign(this, { pw, ph, x0, x1 }); if (!this.view.bare) this.margins(); } // 눈금 글자의 너비에 맞춰 여백을 정한다
    Object.assign(this, { W, HH: ph + MT + MB, pw, ph, x0, x1, dpr });
    this.cv.width = W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.off.width = pw; this.off.height = ph;
    if (!this.g) return;
    const { nx, nz, xc, zc } = this.g; // 화소마다 격자 보간 위치를 미리 계산
    const map = (n, at, c, m, per) => { const I = new Int32Array(n), F = new Float32Array(n), J = new Int32Array(n); for (let q = 0; q < n; q++) { const v = at(q); let i = 0; while (i < m - 2 && c[i + 1] < v) i++; I[q] = i; J[q] = i + 1; F[q] = Math.min(Math.max((v - c[i]) / (c[i + 1] - c[i]), 0), 1);
      if (per && v >= c[m - 1]) { I[q] = m - 1; J[q] = 0; F[q] = (v - c[m - 1]) / (per - c[m - 1]); } } return [I, F, J]; };
    this.mx = map(pw, q => { const v = x0 + (q + 0.5) / pw * (x1 - x0); return (mirror ? Math.abs(v) : v) * unit; }, xc, nx, wrap);
    this.mz = map(ph, q => (z[1] - (q + 0.5) / ph * (z[1] - z[0])) * unit, zc, nz);
    this.sgn = Int8Array.from({ length: pw }, (_, q) => x0 + (q + 0.5) / pw * (x1 - x0) < 0 ? -1 : 1);
  }
  /** 눈금: [값, 글자]의 목록. 글자가 겹치지 않도록 간격을 넓힌다 */
  ticks(a, b, len, gap, fix, name) { let s = fix || nice(b - a, Math.max(Math.min(len / gap, 6), 1)); while (fix && s / (b - a) * len < 0.7 * gap && s < b - a) s *= 2; const o = []; for (let k = Math.ceil(a / s - 1e-9); k * s <= b + 1e-9; k++) o.push([k * s, `${name(k * s)}`]); return o.length > 1 || gap < 20 ? o : this.ticks(a, b, len, gap / 1.5, fix, name); } // 눈금은 둘 이상
  margins() {
    const { ctx, x0, x1, pw, ph, FS, view: v } = this, z = v.z, w = s => ctx.measureText(s).width; ctx.font = `${FS}px ${css('--font-num')}`;
    this.tx = this.ticks(x0, x1, pw, 3 * FS, v.xstep, q => v.mirror ? +Math.abs(q).toFixed(2) : `${+q.toFixed(2)}`.replace('-', '−')); this.tz = this.ticks(z[0], z[1], ph, 1.35 * FS, v.zstep, q => +q.toFixed(2)); const inn = (a, b) => q => q[0] >= a - 1e-9 && q[0] <= b + 1e-9; const thin = (t, len, span, size) => { while (t.length > 2 && t.some((q, i) => i && (q[0] - t[i - 1][0]) / span * len < (size(q) + size(t[i - 1])) / 2 + 0.3 * FS)) t = t.filter((_, i) => i % 2 === (t.length > 3 ? 1 : 0)); return t; }; // 정해진 눈금이 겹치면 하나씩 건너뛴다
    if (v.xt) this.tx = thin(v.xt.filter(inn(x0, x1)), pw, x1 - x0, q => w(q[1])); if (v.zt) this.tz = thin(v.zt.filter(inn(z[0], z[1])), ph, z[1] - z[0], () => 0.7 * FS);
    this.ML = Math.ceil(FS + 16 + Math.max(...this.tz.map(q => w(q[1])))); const [q, s] = this.tx.at(-1); this.MR = Math.max(10, Math.ceil(w(s) / 2 + 2 - (x1 - q) / (x1 - x0) * pw));
  }
  px(x) { return this.ML + (x / this.view.unit - this.x0) / (this.x1 - this.x0) * this.pw; }
  pz(z) { return this.MT + (1 - (z / this.view.unit - this.view.z[0]) / (this.view.z[1] - this.view.z[0])) * this.ph; }
  at(f, qx, qz, odd) { const { nx } = this.g, i = this.mx[0][qx], a = this.mx[1][qx], k = this.mz[0][qz], b = this.mz[1][qz], c = k * nx, j = this.mx[2][qx]; const v = (1 - b) * ((1 - a) * f[c + i] + a * f[c + j]) + b * ((1 - a) * f[c + nx + i] + a * f[c + nx + j]); return v !== v ? this.edge(f, c, i, j, a, b) : odd ? v * this.sgn[qx] : v; }
  /** 값이 없는 칸(NaN)과 이웃한 자리: 가장 가까운 칸에 값이 있으면 값이 있는 칸만으로 보간하고, 없으면 비운다 */
  edge(f, c, i, j, a, b) { const { nx } = this.g, C = b > 0.5 ? c + nx : c; if (Number.isNaN(f[C + (a > 0.5 ? j : i)])) return NaN; let s = 0, w = 0; for (const [p, k] of [[c + i, (1 - b) * (1 - a)], [c + j, (1 - b) * a], [c + nx + i, b * (1 - a)], [c + nx + j, b * a]]) if (k > 0 && f[p] === f[p]) { s += k * f[p]; w += k; } return s / w; }

  draw(fr, o) {
    if (!this.g) return; this.fr = fr; this.o = o;
    const { ctx, pw, ph, dpr, ML, MT } = this, f = fr.f[o.field.key]; if (!f) return;
    const key = o.field.kind + css('--map-mid'); if (this.lk !== key) { this.l = lut(o.field.kind); this.lk = key; }
    const L = this.l, im = this.im && this.im.width === pw && this.im.height === ph ? this.im : (this.im = this.off.getContext('2d').createImageData(pw, ph)), D = im.data, div = o.field.kind !== 'seq', m = o.max;
    const odd = this.view.mirror && o.field.odd;
    for (let q = 0, n = 0; q < ph; q++) for (let x = 0; x < pw; x++, n += 4) {
      let v = this.at(f, x, q, odd) / m; v = div ? (v + 1) * 128 + 0.5 : v * 255 + 0.5;
      const j = 3 * (v < 0 ? 0 : v > (div ? 256 : 255) ? (div ? 256 : 255) : v | 0); D[n] = L[j]; D[n + 1] = L[j + 1]; D[n + 2] = L[j + 2]; D[n + 3] = v === v ? 255 : 0; // 값이 없는 곳은 비운다
    }
    this.off.getContext('2d').putImageData(im, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, this.W, this.HH);
    if (this.view.hole) { ctx.fillStyle = css('--chart-none'); ctx.fillRect(ML, MT, pw, ph); }
    ctx.drawImage(this.off, ML, MT, pw, ph);
    ctx.save(); ctx.beginPath(); ctx.rect(ML, MT, pw, ph); ctx.clip();
    if (o.contour) this.contour(fr.f[o.contour.key], o.contour.step);
    if (o.particles) this.dots(fr.P);
    if (o.arrows) { const [a, b] = this.view.vec || ['u', 'w']; this.arrows(fr.f[a], fr.f[b], o.vscale); }
    if (this.view.marks && o.contour) this.marks(fr.f[o.contour.key], o.contour.step);
    this.land();
    for (const q of o.pins || []) pin(ctx, this.px(q.x * this.view.unit), this.pz(q.z * this.view.unit), q.label);
    ctx.restore(); if (!this.view.bare) this.axes();
  }
  contour(f, step) {
    if (!f) return; const { ctx, pw, ph, ML, MT } = this, s = 4, nx = Math.ceil((pw - 1) / s), nz = Math.ceil((ph - 1) / s);
    const V = new Float32Array((nx + 1) * (nz + 1)); for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) V[k * (nx + 1) + i] = this.at(f, Math.min(i * s, pw - 1), Math.min(k * s, ph - 1)) / step;
    ctx.beginPath(); ctx.strokeStyle = css('--chart-line'); ctx.lineWidth = this.view.marks ? 1.1 : 0.8; trace(ctx, V, nx, nz, s, ML, MT); ctx.stroke();
  }
  /** 지형(g.ground)과 지면의 바다·육지 띠(view.shore) */
  land() {
    const { ctx, ML, MT, pw, ph, g, view: v } = this;
    if (g.ground) { ctx.beginPath(); ctx.moveTo(ML, MT + ph); let i = 0;
      for (let q = 0; q <= pw; q++) { const x = (this.x0 + q / pw * (this.x1 - this.x0)) * v.unit; while (i < g.nx - 2 && g.xc[i + 1] < x) i++; const a = (x - g.xc[i]) / (g.xc[i + 1] - g.xc[i]); ctx.lineTo(ML + q, this.pz((1 - a) * g.ground[i] + a * g.ground[i + 1])); }
      ctx.lineTo(ML + pw, MT + ph); ctx.closePath(); ctx.fillStyle = css('--chart-land'); ctx.fill(); ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.2; ctx.stroke(); }
    if (g.blocks) { ctx.fillStyle = css('--chart-land'); ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.2; for (const b of g.blocks) { const X = this.px(b.x0), Y = this.pz(b.h), w = this.px(b.x1) - X, h = MT + ph - Y; ctx.fillRect(X, Y, w, h); ctx.strokeRect(X, Y, w, h); } }
    if (v.geo) { const path = (a, close) => { ctx.moveTo(this.px(a[0] * v.unit), this.pz(a[1] * v.unit)); for (let i = 2; i < a.length; i += 2) ctx.lineTo(this.px(a[i] * v.unit), this.pz(a[i + 1] * v.unit)); if (close) ctx.closePath(); };
      ctx.beginPath(); for (const a of v.geo.land) path(a, true); ctx.fillStyle = css('--chart-land'); ctx.fill();
      ctx.beginPath(); for (const a of v.geo.coast) path(a); ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1; ctx.lineJoin = 'round'; ctx.stroke(); }
    if (v.dom) { ctx.beginPath(); for (const d of v.dom) if (d > this.x0 && d < this.x1) { const X = Math.round(this.px(d * v.unit)) + 0.5; ctx.moveTo(X, MT); ctx.lineTo(X, MT + ph); } ctx.strokeStyle = css('--color-ink-2'); ctx.lineWidth = 1.5; ctx.stroke(); }
    if (v.shore) { const c = this.px(0), h = 7; ctx.fillStyle = css('--chart-sea'); ctx.fillRect(ML, MT + ph - h, c - ML, h); ctx.fillStyle = css('--chart-land'); ctx.fillRect(c, MT + ph - h, ML + pw - c, h); }
  }
  marks(f, step) { // 일기도처럼 고기압은 파랑 '고', 저기압은 빨강 '저'
    if (!f) return; const { ctx, g, pw, ph, ML, MT } = this; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.strokeStyle = css('--color-paper');
    for (const q of extremes(f, g.nx, g.nz, 0.75 * step)) { const X = this.px(g.xc[q.i]), Z = this.pz(g.zc[q.k]); if (X < ML + 16 || X > ML + pw - 16 || Z < MT + 18 || Z > MT + ph - 34) continue;
      ctx.font = `700 26px ${css('--font-body')}`; ctx.lineWidth = 4; ctx.fillStyle = css(q.high ? '--chart-high' : '--chart-low'); const c = q.high ? '고' : '저'; ctx.strokeText(c, X, Z); ctx.fillText(c, X, Z);
      ctx.font = `17px ${css('--font-num')}`; ctx.lineWidth = 3.5; const n = `${q.v > 0 ? '+' : '−'}${Math.abs(q.v).toFixed(0)}`; ctx.strokeText(n, X, Z + 23); ctx.fillText(n, X, Z + 23); }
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
      const a = this.at(u, x, z, this.view.mirror), b = this.at(w, x, z), sp = Math.hypot(a, b), L = Math.min(sp / vs, 1.6) * s * 0.9; if (!(L >= 2)) continue;
      const cx = a / sp, cy = -b / sp, X = ML + x - cx * L / 2, Y = MT + z - cy * L / 2, ex = X + cx * L, ey = Y + cy * L, h = Math.min(5, L * 0.45);
      ctx.moveTo(X, Y); ctx.lineTo(ex, ey); ctx.moveTo(ex - h * (cx - cy * 0.6), ey - h * (cy + cx * 0.6)); ctx.lineTo(ex, ey); ctx.lineTo(ex - h * (cx + cy * 0.6), ey - h * (cy - cx * 0.6));
    }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  axes() {
    const { ctx, pw, ph, ML, MT, W, HH, FS, view: v } = this, font = (n, f = '--font-body') => { ctx.font = `${n}px ${css(f)}`; }, fit = (s, len) => { font(FS); font(Math.min(FS, Math.floor(FS * len / ctx.measureText(s).width))); };
    font(FS, '--font-num'); ctx.fillStyle = css('--color-muted'); ctx.strokeStyle = css('--color-rule-2'); ctx.lineWidth = 1; ctx.strokeRect(ML + 0.5, MT + 0.5, pw - 1, ph - 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; for (const [q, s] of this.tx) ctx.fillText(s, this.px(q * v.unit), MT + ph + 0.35 * FS);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; for (const [q, s] of this.tz) ctx.fillText(s, ML - 8, this.pz(q * v.unit));
    const xl = v.xlabel || (v.mirror ? '중심축에서의 거리 (km)' : '수평 거리 (km)'), zl = v.zlabel ?? '고도 (km)'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    fit(xl, W); const h = ctx.measureText(xl).width / 2; ctx.fillText(xl, Math.max(h, Math.min(ML + pw / 2, W - h)), HH);
    if (zl) { fit(zl, ph + MT); ctx.save(); ctx.translate(FS / 2 + 1, MT + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'middle'; ctx.fillText(zl, 0, 0); ctx.restore(); }
  }
  probe(e) {
    if (!this.fr) return; const b = this.cv.getBoundingClientRect(), x = Math.floor(e.clientX - b.left - this.ML), y = Math.floor(e.clientY - b.top - this.MT);
    if (x < 0 || y < 0 || x >= this.pw || y >= this.ph) { this.tip.hidden = true; return; }
    const { field } = this.o, f = this.fr.f, X = this.x0 + x / this.pw * (this.x1 - this.x0), Z = this.view.z[1] - y / this.ph * (this.view.z[1] - this.view.z[0]);
    this.tip.hidden = false; const [a, c] = this.view.vec || ['u', 'w']; this.tip.innerHTML = `${this.view.where ? this.view.where(X, Z) : `${(this.view.mirror ? Math.abs(X) : X).toFixed(1)} km, 고도 ${Z.toFixed(2)} km`}<br>${field.label} <b>${fmt(this.at(f[field.key], x, y, this.view.mirror && field.odd) * (field.scale || 1))} ${field.unit}</b><br>${a} ${fmt(this.at(f[a], x, y, this.view.mirror))}, ${c} ${fmt(this.at(f[c], x, y))} m/s`;
    this.tip.style.left = Math.min(x + this.ML + 14, this.W - 190) + 'px'; this.tip.style.top = Math.max(y - 20, 0) + 'px';
  }
}

/** 축대칭 흐름을 따라 움직이는 공기 입자를 비스듬히 본 그림. 방위각도 계산된 접선풍으로 적분한 값 */
export class SwirlView {
  constructor(cv, view) { this.cv = cv; this.view = view; this.ctx = cv.getContext('2d'); this.prev = []; }
  grid() { this.prev = []; this.size(); }
  size() { const dpr = Math.min(devicePixelRatio || 1, 2); this.W = this.cv.parentElement.clientWidth; this.HH = Math.round(this.W * 0.96); this.cv.width = this.W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.dpr = dpr; }
  draw(fr) {
    const { ctx, W, HH, dpr } = this, FS = axisPx(), u = this.view.unit, R = this.view.x[1] * 1.05, sc = W / 2 / R / 1.04, tilt = 0.28, rim = 5 * sc * tilt, y0 = HH - FS - 10 - rim, zs = (y0 - rim) / this.view.z[1];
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
    ctx.globalAlpha = 1; ctx.fillStyle = css('--color-muted'); const say = '바닥 원의 간격 1 km'; ctx.font = `${FS}px ${css('--font-body')}`; ctx.font = `${Math.min(FS, Math.floor(FS * W / ctx.measureText(say).width))}px ${css('--font-body')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(say, W / 2, HH);
  }
}
