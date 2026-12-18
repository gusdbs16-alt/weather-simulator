// 3차원 스칼라장(와도 크기)의 볼륨 렌더링. 평행 투영이며, 광선마다 앞에서 뒤로 색과 불투명도를 쌓는다 (방출–흡수 모형).
// 끌거나 방향키로 돌린다. view: { max(색 막대의 최댓값), side(상자 한 변의 글자), axes(['x','y','z']) }
import { lut, css } from './colors.js';
import { axisPx } from './view.js';

export class VolumeView {
  constructor(cv, view) {
    Object.assign(this, { cv, view, ctx: cv.getContext('2d'), yaw: 0.62, pitch: 0.42, off: document.createElement('canvas') });
    let x0 = 0, y0 = 0, on = false; const turn = (a, b) => { this.yaw += a; this.pitch = Math.min(1.45, Math.max(-1.45, this.pitch + b)); this.later(); };
    cv.addEventListener('pointerdown', e => { on = true; x0 = e.clientX; y0 = e.clientY; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!on) return; turn((e.clientX - x0) * 0.01, (e.clientY - y0) * 0.01); x0 = e.clientX; y0 = e.clientY; });
    cv.addEventListener('pointerup', () => { on = false; }); cv.addEventListener('pointercancel', () => { on = false; });
    cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key]; if (k) { e.preventDefault(); turn(...k); } });
  }
  grid() { this.size(); }
  size() { const dpr = Math.min(devicePixelRatio || 1, 2); this.W = this.cv.parentElement.clientWidth; this.HH = Math.round(this.W * 0.92); this.cv.width = this.W * dpr; this.cv.height = this.HH * dpr; this.cv.style.height = this.HH + 'px'; this.dpr = dpr; }
  later() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  draw(fr) { if (fr.f.vol) { this.f = fr.f.vol; this.render(); } }
  /** 카메라의 오른쪽, 위, 앞(화면 안쪽) 방향 */
  basis() { const { yaw: a, pitch: b } = this, h = [-Math.sin(a), Math.cos(a), 0]; return [[Math.cos(a), Math.sin(a), 0], [Math.sin(b) * h[0], Math.sin(b) * h[1], Math.cos(b)], [Math.cos(b) * h[0], Math.cos(b) * h[1], -Math.sin(b)]]; }
  render() {
    const { f, ctx, W, HH, dpr } = this; if (!f || !W) return;
    const n = Math.round(Math.cbrt(f.length)), FS = axisPx(), [R, U, F] = this.basis(), c = (n - 1) / 2, S = (n - 1) * Math.sqrt(3) * 1.04;
    const side = Math.min(W, HH - 1.6 * FS), Q = Math.min(200, Math.round(side / 2)), L = this.lk === css('--map-mid') ? this.L : (this.lk = css('--map-mid'), this.L = lut('seq')), max = this.view.max;
    if (this.off.width !== Q) { this.off.width = this.off.height = Q; this.im = this.off.getContext('2d').createImageData(Q, Q); }
    const D = this.im.data, bg = [255, 255, 255], nn = n * n, at = (x, y, z) => { // 삼선형 보간
      const i = Math.min(x | 0, n - 2), j = Math.min(y | 0, n - 2), k = Math.min(z | 0, n - 2), a = x - i, b = y - j, g = z - k, o = i + n * j + nn * k;
      const p = (1 - a) * f[o] + a * f[o + 1], q = (1 - a) * f[o + n] + a * f[o + n + 1], r = (1 - a) * f[o + nn] + a * f[o + nn + 1], s = (1 - a) * f[o + nn + n] + a * f[o + nn + n + 1];
      return (1 - g) * ((1 - b) * p + b * q) + g * ((1 - b) * r + b * s); };
    for (let py = 0; py < Q; py++) for (let px = 0; px < Q; px++) {
      const X = (px + 0.5) / Q * S - S / 2, Y = S / 2 - (py + 0.5) / Q * S, o = [c + X * R[0] + Y * U[0], c + X * R[1] + Y * U[1], c + X * R[2] + Y * U[2]];
      let t0 = -S, t1 = S; for (let d = 0; d < 3; d++) { if (Math.abs(F[d]) < 1e-9) { if (o[d] < 0 || o[d] > n - 1) t1 = -1e9; continue; } let a = (0 - o[d]) / F[d], b = (n - 1 - o[d]) / F[d]; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      let cr = 0, cg = 0, cb = 0, T = 1; const e = 4 * (px + Q * py);
      for (let t = t0 + 0.5 * 64 / n; t < t1 && T > 0.02; t += 64 / n) { // 한 걸음 = 64칸 격자의 한 칸
        const v = at(o[0] + t * F[0], o[1] + t * F[1], o[2] + t * F[2]) / max; if (v < 0.12) continue;
        const w = Math.min(1, (v - 0.12) / 0.88), al = Math.min(0.9, 0.42 * w * w), j = 3 * Math.min(255, (Math.min(v, 1) * 255) | 0);
        cr += T * al * L[j]; cg += T * al * L[j + 1]; cb += T * al * L[j + 2]; T *= 1 - al; }
      D[e] = cr + T * bg[0]; D[e + 1] = cg + T * bg[1]; D[e + 2] = cb + T * bg[2]; D[e + 3] = 255;
    }
    this.off.getContext('2d').putImageData(this.im, 0, 0);
    const x0 = (W - side) / 2, y0 = 0, sc = side / S, pr = p => { const d = [p[0] - c, p[1] - c, p[2] - c]; return [x0 + side / 2 + sc * (d[0] * R[0] + d[1] * R[1] + d[2] * R[2]), y0 + side / 2 - sc * (d[0] * U[0] + d[1] * U[1] + d[2] * U[2]), d[0] * F[0] + d[1] * F[1] + d[2] * F[2]]; };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, HH); ctx.imageSmoothingEnabled = true; ctx.drawImage(this.off, x0, y0, side, side);
    const m = n - 1, P = [0, 1, 2, 3, 4, 5, 6, 7].map(b => pr([b & 1 ? m : 0, b & 2 ? m : 0, b & 4 ? m : 0])), E = []; // 상자의 모서리: 뒤쪽은 옅게
    for (let a = 0; a < 8; a++) for (const s of [1, 2, 4]) if (!(a & s)) E.push([a, a | s]);
    const back = Math.max(...P.map(p => p[2])); ctx.lineWidth = 1.2;
    for (const [a, b] of E) { const far = P[a][2] === back || P[b][2] === back; ctx.strokeStyle = css(far ? '--color-rule' : '--color-rule-2'); ctx.setLineDash(far ? [4, 4] : []); ctx.beginPath(); ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); ctx.stroke(); }
    ctx.setLineDash([]); ctx.fillStyle = css('--color-muted'); ctx.font = `${FS}px ${css('--font-body')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const o = [0, 1, 2, 3].reduce((m, q) => P[q][2] < P[m][2] ? q : m, 0); // 앞쪽 아래 꼭짓점에서 나가는 세 모서리에 축 이름
    for (const [d, s] of [[1, 'x'], [2, 'y'], [4, 'z']]) { const a = P[o], b = P[o ^ d], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ox = -dy / l, oy = dx / l, sg = (ox * (mx - x0 - side / 2) + oy * (my - side / 2)) > 0 ? 1 : -1; ctx.fillText(s, mx + sg * ox * 0.8 * FS, my + sg * oy * 0.8 * FS); }
    const say = this.view.side; ctx.font = `${Math.min(FS, Math.floor(FS * W / ctx.measureText(say).width))}px ${css('--font-body')}`; ctx.textBaseline = 'bottom'; ctx.fillText(say, W / 2, HH);
  }
}
