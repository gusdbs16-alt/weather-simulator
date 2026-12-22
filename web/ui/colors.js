// 색: 부호가 있는 값은 0을 중심으로 한 파랑–빨강 발산형, 크기는 한 색상의 순차형
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const BLUE = ['#9dc8f7', '#519ced', '#2370cd', '#0f4a96', '#0a2c5c'], RED = ['#f6bdb9', '#ea7f7c', '#d2403f', '#96262a', '#5c1418'];
// 어두운 바탕에 긋는 유선의 색 (빌딩풍): 느린 곳은 파랑, 빠른 곳은 주황과 빨강
const WIND = ['#24449c', '#2f6fd6', '#35b4e6', '#8fe0e0', '#ffd591', '#ff8f45', '#ea3a2f'];
const ramp = (stops, n) => { const c = stops.map(hex), o = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { const x = i / (n - 1) * (c.length - 1), a = Math.min(Math.floor(x), c.length - 2), f = x - a; for (let j = 0; j < 3; j++) o[3 * i + j] = c[a][j] + f * (c[a + 1][j] - c[a][j]); } return o; };
export const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function lut(kind) {
  const mid = css('--map-mid');
  if (kind === 'wind') return ramp(WIND, 256);
  return kind === 'seq' ? ramp([mid, ...BLUE], 256) : ramp([...BLUE].reverse().concat(mid, RED), 257);
}
