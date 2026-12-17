// 길이가 2의 거듭제곱인 복소 FFT. 정방향은 exp(−i), 역방향은 exp(+i)이며 어느 쪽도 나누지 않는다.
export class FFT {
  constructor(n) {
    if (n & (n - 1)) throw new Error('FFT 길이는 2의 거듭제곱이어야 합니다'); this.n = n;
    this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2); for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos(2 * Math.PI * i / n); this.s[i] = Math.sin(2 * Math.PI * i / n); }
    this.rev = new Uint32Array(n); for (let i = 0, j = 0; i < n; i++) { this.rev[i] = j; let b = n >> 1; while (b && j & b) { j ^= b; b >>= 1; } j |= b; }
  }
  /** re, im의 o부터 간격 1로 n개를 제자리에서 변환 */
  run(re, im, o, inverse) {
    const { n, c, s, rev } = this, sg = inverse ? 1 : -1;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[o + i]; re[o + i] = re[o + j]; re[o + j] = t; t = im[o + i]; im[o + i] = im[o + j]; im[o + j] = t; } }
    for (let h = 1, st = n >> 1; h < n; h <<= 1, st >>= 1) for (let k = 0; k < h; k++) {
      const wr = c[k * st], wi = sg * s[k * st];
      for (let i = o + k; i < o + n; i += 2 * h) { const j = i + h, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr; re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi; }
    }
  }
}
/** n×n 2차원 변환. 정방향만 n²으로 나눈다 */
export class FFT2 {
  constructor(n) { this.n = n; this.f = new FFT(n); this.a = new Float64Array(n * n); this.b = new Float64Array(n * n); }
  flip(x, y) { const { n } = this, B = 16; for (let J = 0; J < n; J += B) for (let I = 0; I < n; I += B) for (let j = J; j < J + B; j++) for (let i = I; i < I + B; i++) y[i * n + j] = x[j * n + i]; }
  run(re, im, inverse) {
    const { n, f, a, b } = this; for (let j = 0; j < n; j++) f.run(re, im, j * n, inverse);
    this.flip(re, a); this.flip(im, b); for (let j = 0; j < n; j++) f.run(a, b, j * n, inverse); this.flip(a, re); this.flip(b, im);
    if (!inverse) { const q = 1 / (n * n); for (let i = 0; i < n * n; i++) { re[i] *= q; im[i] *= q; } }
  }
}
