// 이동 사각형으로 등치선을 긋는다. V는 간격 step으로 나눈 값이고 (nx+1)×(nz+1)개다. 값 …, −1.5, −0.5, 0.5, … 배에 선을 긋는다.
import { css } from './colors.js';
export function trace(ctx, V, nx, nz, s, ox, oy) {
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const c = k * (nx + 1) + i, q = [V[c], V[c + 1], V[c + nx + 2], V[c + nx + 1]], lo = Math.min(...q), hi = Math.max(...q); if (!(hi >= lo)) continue;
    for (let l = Math.ceil(lo - 0.5) + 0.5; l < hi; l++) {
      const P = []; for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if ((a < l) !== (b < l)) { const t = (l - a) / (b - a); P.push([[i + t, k], [i + 1, k + t], [i + 1 - t, k + 1], [i, k + 1 - t]][e]); } }
      for (let j = 0; j + 1 < P.length; j += 2) { ctx.moveTo(ox + P[j][0] * s, oy + P[j][1] * s); ctx.lineTo(ox + P[j + 1][0] * s, oy + P[j + 1][1] * s); }
    }
  }
}
/** 위치 표시: 작은 세모와 이름 */
export function pin(ctx, x, y, label) { ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y + 5); ctx.lineTo(x - 7, y + 5); ctx.closePath(); ctx.fillStyle = css('--color-ink'); ctx.strokeStyle = css('--color-paper'); ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.stroke(); ctx.fill(); ctx.font = `700 15px ${css('--font-body')}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.strokeText(label, x, y + 8); ctx.fillText(label, x, y + 8); }
/** 동서로 이어진 격자에서 둘레보다 뚜렷이 높거나 낮은 곳을 찾는다: [{i, k, v, high}] */
export function extremes(f, nx, nz, min, r = 8) {
  const o = []; for (let k = 2; k < nz - 2; k++) for (let i = 0; i < nx; i++) { const v = f[k * nx + i]; if (Math.abs(v) < min) continue; const s = Math.sign(v); let ok = true;
    for (let b = -r; b <= r && ok; b++) for (let a = -r; a <= r; a++) { const K = k + b; if (K < 0 || K >= nz || (!a && !b)) continue; const w = f[K * nx + (i + a + nx) % nx]; if (s * w > s * v || (w === v && (b < 0 || (!b && a < 0)))) { ok = false; break; } }
    if (ok) o.push({ i, k, v, high: s > 0 }); } return o;
}
