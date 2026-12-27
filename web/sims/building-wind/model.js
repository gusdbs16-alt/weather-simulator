// 빌딩풍 탭의 조절값과 화면 설정. 계산은 worker.js가 맡는다 (core/worker.js를 쓰지 않는다)
import { H_LIST, W_LIST, S_LIST, boxes } from './physics.js';
import { fileOf } from './frame.js';
export const LAYOUTS = [['single', '단독 건물'], ['two', '나란한 두 건물'], ['podium', '저층부 위의 고층'], ['array', '블록 배열 (3 × 3)']];
/** 화면에서 고를 수 있는 배치의 수 (LAYOUTS의 앞에서부터). 그 배치의 검증(B6, B9)이 끝나고 모든 조합의 평균장이 갖추어졌을 때만 늘린다 (계획 8절의 단계별 공개) */
export const OPEN = 1;
/** 조절값 → 계산된 조합 { layout, H, W, S, dir }. 배치에 없는 값은 가장 가까운 값으로 옮긴다 (블록 배열의 W ≤ 56 m, S ≤ 40 m. 저층부 위의 고층은 H ≥ 40 m) */
export function combo(p) {
  const layout = LAYOUTS[p.layout ?? 0][0], arr = layout === 'array';
  return { layout, H: layout === 'podium' ? Math.max(p.H, 40) : p.H, W: W_LIST[Math.min(p.W, arr ? 1 : 2)], S: S_LIST[Math.min(p.S ?? 1, arr ? 2 : 3)], dir: p.oblique ? 45 : 0 };
}
/** 순간 바람을 서버에서 계산해 둔 조합과 그 길이 [s] (web/data/bw/play.json과 같아야 한다). 나머지는 방문자의 그래픽카드로 계산한다 */
export const PLAY = { 'single-h80-w40-d0': 120 };
export const boxesOf = p => boxes(combo(p));
export default {
  id: 'building-wind', kind: 'map', gpu: true,
  params: [
    { key: 'layout', label: '건물 배치', fmt: v => LAYOUTS[v][1], min: 0, max: OPEN - 1, step: 1, def: 0 },
    { key: 'H', label: '건물 높이 H', unit: 'm', min: H_LIST[0], max: H_LIST.at(-1), step: H_LIST[1] - H_LIST[0], def: 80, sub: p => LAYOUTS[p.layout ?? 0][0] === 'podium' && p.H < 40 ? '저층부(20 m) 위의 고층부는 40 m 이상입니다. 40 m로 계산합니다.' : '' },
    { key: 'W', label: '건물 폭 W', fmt: v => `${W_LIST[v]} m`, min: 0, max: W_LIST.length - 1, step: 1, def: 0, sub: p => LAYOUTS[p.layout ?? 0][0] === 'array' && p.W > 1 ? '블록 배열은 56 m까지입니다. 56 m로 계산합니다.' : '' },
    { key: 'S', label: '건물 사이 간격 S', fmt: v => `${S_LIST[v]} m`, min: 0, max: S_LIST.length - 1, step: 1, def: 1, sub: p => { const l = LAYOUTS[p.layout][0]; return l === 'single' || l === 'podium' ? '이 배치에서는 쓰이지 않습니다.' : l === 'array' && p.S > 2 ? '블록 배열은 40 m까지입니다. 40 m로 계산합니다.' : ''; } },
    { key: 'oblique', label: '풍향 45° (해제하면 건물 면에 수직)', type: 'bool', def: false },
  ].filter(q => OPEN > 1 || (q.key !== 'layout' && q.key !== 'S')), // 단독 건물만 열려 있으면 배치와 간격은 고를 것이 없다
  view: { wind: ['u', 'v'], bar: 100, where: (x, y, v) => `x ${x.toFixed(0)} m, y ${y.toFixed(0)} m, 풍속비 ${v.toFixed(2)}` },
  tMax: p => PLAY[fileOf(combo(p))] ?? 600, // 재생하는 기록의 길이, 기록이 없으면 순간 계산의 길이 [s]
};
