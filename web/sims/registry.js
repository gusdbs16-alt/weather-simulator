// 탭 목록. ready가 false인 탭은 이름만 보이고 열리지 않는다.
export const SIMS = [
  { id: 'gust-front', title: '돌풍전선', ready: true },
  { id: 'tornado', title: '토네이도 형성', ready: false },
  { id: 'convective-cell', title: '대류셀 생애주기', ready: false },
  { id: 'squall-line', title: '스콜선과 시어', ready: false },
  { id: 'mountain-wave', title: '산악파·강풍', ready: false },
  { id: 'sea-breeze', title: '해륙풍', ready: false },
];
export const loadModel = id => import(`./${id}/model.js`).then(m => m.default);
export const loadContent = id => import(`./${id}/content.js`).then(m => m.default);
