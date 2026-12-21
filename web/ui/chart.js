// 시계열: 선 1~2개 + 이전 실행(회색). 십자선으로 값 읽기. 설정 floor: 축 상한의 최솟값 (누적량이 처음 생길 때 10⁻¹¹ 같은 작은 값에 축이 맞춰지지 않게)
import { chartPx, fmt, nice } from './view.js';
import { inline } from './inline.js';
export class Chart {
  constructor(root, spec, tMax, time = { sec: 60, name: '분' }) {
    this.T = time; this.s = spec; this.tMax = tMax; this.prev = null; this.data = []; root.className = 'chart';
    root.innerHTML = `<p class="cap">${spec.title} (${spec.unit})</p><svg role="img" aria-label="${spec.title} 시계열"></svg><div class="tip" hidden></div><div class="keys"></div>`; inline(root);
    this.svg = root.querySelector('svg'); this.tip = root.querySelector('.tip'); this.keys = root.querySelector('.keys');
    this.svg.addEventListener('pointermove', e => { const b = this.svg.getBoundingClientRect(); this.hx = e.clientX - b.left; this.draw(); });
    this.svg.addEventListener('pointerleave', () => { this.hx = null; this.draw(); }); new ResizeObserver(() => { if (this.svg.clientWidth !== this.W) this.draw(); }).observe(this.svg);
  }
  reset(keep, tMax) { if (keep && this.data.length > 3) this.prev = this.data; this.data = []; this.tMax = tMax; this.draw(); }
  push(t, d) { const l = this.data.at(-1); if (!l || t > l[0]) this.data.push([t, ...this.s.lines.map(q => d[q.key])]); }
  draw() {
    const FS = chartPx(), CH = 0.6 * FS, T = Math.ceil(0.6 * FS), B = Math.ceil(2.4 * FS + 6), HH = T + B + Math.max(172, 4.6 * FS); // CH: 고정폭 숫자 한 자의 너비
    this.svg.style.height = `${HH}px`; const { s } = this, all = [...this.data, ...(this.prev || [])].flatMap(r => r.slice(1)).filter(Number.isFinite); if (s.zero !== false) all.push(0);
    let lo = Math.min(...all), hi = Math.max(...all); if (s.floor) hi = Math.max(hi, s.floor); if (!(hi > lo)) { lo = Math.min(0, lo || 0); hi = lo + 1; } const st = nice(hi - lo, FS > 30 ? 3 : 4); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st - 1e-9) * st;
    const W = this.W = this.svg.clientWidth || 400, name = v => `${+(Math.round(v / st) * st).toPrecision(6)}`, tm = this.tMax / this.T.sec, R = CH * 1.5 + 2; let n = 1; for (let v = lo; v <= hi + 1e-9; v += st) n = Math.max(n, name(v).length); const L = Math.ceil(n * CH) + 10;
    const X = t => L + t / this.tMax * (W - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (HH - T - B); let h = '';
    for (let v = lo; v <= hi + 1e-9; v += st) h += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--color-rule)"/><text x="${L - 8}" y="${Y(v) + 0.35 * FS}" text-anchor="end">${name(v)}</text>`;
    const nt = Math.max(2, Math.min(5, (W - L - R) / ((`${Math.floor(tm)}`.length + 0.6) * CH))), ts = this.T.ticks?.find(q => tm / q <= nt) || nice(tm, nt); for (let m = 0; m <= tm + 1e-9; m += ts) h += `<text x="${X(m * this.T.sec)}" y="${HH - B + 1.2 * FS}" text-anchor="middle">${+m.toFixed(2)}</text>`; h += `<text x="${(L + W - R) / 2}" y="${HH - 0.25 * FS}" text-anchor="middle" font-family="var(--font-body)">시간 (${this.T.name})</text>`;
    const path = (D, j) => { let p = '', pen = false; for (const r of D) { if (!Number.isFinite(r[j])) { pen = false; continue; } p += `${pen ? 'L' : 'M'}${X(r[0]).toFixed(1)} ${Y(r[j]).toFixed(1)}`; pen = true; } return p; };
    s.lines.forEach((q, j) => { if (this.prev) h += `<path d="${path(this.prev, j + 1)}" fill="none" stroke="var(--series-prev)" stroke-width="2" ${j ? 'stroke-dasharray="5 4"' : ''}/>`; });
    s.lines.forEach((q, j) => { h += `<path d="${path(this.data, j + 1)}" fill="none" stroke="var(--series-${j + 1})" stroke-width="2" ${q.dash ? 'stroke-dasharray="5 4"' : ''}/>`; });
    if (s.empty && this.data.length > 3 && !this.data.some(r => r.slice(1).some(Number.isFinite))) h += `<text x="${(L + W - R) / 2}" y="${(HH - B + T) / 2}" text-anchor="middle" font-size="17" font-family="var(--font-body)">${s.empty}</text>`;
    this.tip.hidden = true;
    if (this.hx && this.data.length) { const t = (this.hx - L) / (W - L - R) * this.tMax, near = D => D.reduce((a, r) => Math.abs(r[0] - t) < Math.abs(a[0] - t) ? r : a), r = near(this.data);
      h += `<line x1="${X(r[0])}" x2="${X(r[0])}" y1="${T}" y2="${HH - B}" stroke="var(--color-muted)"/>`; const pr = this.prev && near(this.prev);
      this.tip.hidden = false; this.tip.style.top = `${this.svg.offsetTop + 4}px`; const far = r[0] > this.tMax / 2; this.tip.style.left = far ? `${L + 12}px` : 'auto'; this.tip.style.right = far ? 'auto' : '0';
      this.tip.innerHTML = `${(r[0] / this.T.sec).toFixed(1)}${this.T.name}` + s.lines.map((q, j) => `<br>${q.label} <b>${fmt(r[j + 1])}</b>${pr ? ` (이전 ${fmt(pr[j + 1])})` : ''}`).join(''); inline(this.tip); }
    this.svg.innerHTML = `<g font-size="${FS}" fill="var(--color-muted)">${h}</g>`;
    this.keys.innerHTML = (s.lines.length > 1 ? s.lines.map((q, j) => `<span><i style="border-color:var(--series-${j + 1});${q.dash ? 'border-top-style:dashed' : ''}"></i>${q.label}</span>`).join('') : '') + (this.prev ? '<span><i style="border-color:var(--series-prev)"></i>이전 실행</span>' : ''); inline(this.keys);
  }
}
