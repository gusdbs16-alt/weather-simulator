// 에너지 스펙트럼 E(k)의 로그–로그 그림. 지금 장면(파랑), 처음(회색), 참고 기울기 k^(−5/3)(점선)
import { chartPx } from './view.js';
export class Spectrum {
  constructor(root, spec) {
    this.s = spec; root.className = 'chart'; root.innerHTML = `<p class="cap">${spec.title} (${spec.unit})</p><svg role="img" aria-label="${spec.title}"></svg><div class="keys"></div>`;
    this.svg = root.querySelector('svg'); this.keys = root.querySelector('.keys'); new ResizeObserver(() => { if (this.svg.clientWidth !== this.W) this.draw(); }).observe(this.svg);
  }
  reset() { this.first = null; this.now = null; this.draw(); }
  push(e) { if (!this.first) this.first = e; this.now = e; }
  draw() {
    const FS = chartPx(), CH = 0.6 * FS, T = Math.ceil(0.6 * FS), B = Math.ceil(2.4 * FS + 6), HH = T + B + Math.max(172, 4.6 * FS), { s } = this; this.svg.style.height = `${HH}px`;
    const W = this.W = this.svg.clientWidth || 400, [k0, k1] = s.k, [p0, p1] = s.decades, L = Math.ceil(4 * CH) + 14, R = CH + 4;
    const X = k => L + Math.log10(k / k0) / Math.log10(k1 / k0) * (W - L - R), Y = v => T + (p1 - Math.log10(v)) / (p1 - p0) * (HH - T - B); let h = '';
    const every = (HH - T - B) / (p1 - p0) < 1.3 * FS ? 2 : 1; for (let p = p0; p <= p1; p++) h += `<line x1="${L}" x2="${W - R}" y1="${Y(10 ** p)}" y2="${Y(10 ** p)}" stroke="var(--color-rule)"/><text x="${L - 8}" y="${Y(10 ** p) + 0.35 * FS}" text-anchor="end">${(p1 - p) % every ? '' : `10<tspan dy="${-0.4 * FS}" font-size="${0.7 * FS}">${p}</tspan>`}</text>`;
    for (const k of s.ticks) h += `<text x="${X(k)}" y="${HH - B + 1.2 * FS}" text-anchor="middle">${k}</text>`;
    h += `<text x="${(L + W - R) / 2}" y="${HH - 0.25 * FS}" text-anchor="middle" font-family="var(--font-body)">${s.xlabel}</text>`;
    const line = (e, col, w, dash = '') => { let d = '', pen = false; for (let k = k0; k <= k1; k++) { const v = e[k]; if (!(v > 10 ** p0)) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; } const dots = e.map((v, k) => k >= k0 && k <= k1 && v > 10 ** p0 && !(e[k - 1] > 10 ** p0) && !(e[k + 1] > 10 ** p0) ? `<circle cx="${X(k)}" cy="${Y(v)}" r="4" fill="${col}"/>` : '').join(''); // 이웃이 없는 점은 동그라미로
      return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" ${dash}/>${dots}`; };
    if (this.now) { const a = 3, v = this.now[a]; if (v > 0) h += `<path d="M${X(a)} ${Y(v)}L${X(k1)} ${Y(v * (k1 / a) ** (-5 / 3))}" stroke="var(--color-muted)" stroke-width="1.5" stroke-dasharray="5 4" fill="none"/>`; }
    if (this.first) h += line(this.first, 'var(--series-prev)', 2); if (this.now) h += line(this.now, 'var(--series-1)', 2);
    this.svg.innerHTML = `<g font-size="${FS}" fill="var(--color-muted)">${h}</g>`;
    this.keys.innerHTML = `<span><i style="border-color:var(--series-1)"></i>현재</span><span><i style="border-color:var(--series-prev)"></i>초기</span><span><i style="border-color:var(--color-muted);border-top-style:dashed"></i>기울기 −5/3 (비교용)</span>`;
  }
}
