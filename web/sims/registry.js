// 규모와 현상 목록. 규모 경계는 Orlanski (1975, doi:10.1175/1520-0477-56.5.527)를 따른다. 길이 단위 m.
export const SCALES = [
  { id: 'planetary', title: '행성규모', range: '10,000 km 이상', lo: 1e7, hi: 4e7, about: '지구를 한 바퀴 도는 크기의 흐름. 정상파, 초장파, 대기 조석' },
  { id: 'synoptic', title: '종관규모', range: '2,000~10,000 km', lo: 2e6, hi: 1e7, about: '일기도에서 보는 고기압과 저기압. 중위도의 경압파' },
  { id: 'meso', title: '중규모', range: '2~2,000 km', lo: 2e3, hi: 2e6, about: '전선과 태풍, 스콜선, 뇌우, 그리고 뇌우가 낳는 토네이도' },
  { id: 'micro', title: '미규모', range: '2 km 이하', lo: 20, hi: 2e3, about: '먼지회오리, 열기포, 난류' },
];
// ready가 false인 현상은 이름만 보이고 열리지 않는다. lo·hi는 그 현상의 크기다.
// parent: 크기는 한 칸 아래지만 그것을 만드는 현상의 규모에 둔다 (토네이도: 200 m~2 km, 중규모 뇌우에서 생긴다).
export const SIMS = [
  { id: 'rossby-wave', scale: 'planetary', title: '로스비파', lo: 1e7, hi: 4e7, about: '중위도 서풍을 구불거리게 하는 지구 규모의 물결', ready: true },
  { id: 'cyclone', scale: 'synoptic', title: '온대저기압', lo: 2e6, hi: 1e7, about: '남북 온도차에서 에너지를 얻어 자라는 저기압', ready: true },
  { id: 'squall-line', scale: 'meso', title: '스콜선과 시어', lo: 2e4, hi: 2e5, about: '줄지어 선 뇌우와 하층 시어', ready: false },
  { id: 'mountain-wave', scale: 'meso', title: '산악파와 강풍', lo: 2e4, hi: 2e5, about: '산을 넘는 공기의 파동과 풍하측 강풍', ready: false },
  { id: 'sea-breeze', scale: 'meso', title: '해륙풍', lo: 2e4, hi: 2e5, about: '바다와 육지의 온도 차가 만드는 바람', ready: false },
  { id: 'gust-front', scale: 'meso', title: '돌풍전선', lo: 2e3, hi: 2e4, about: '뇌우에서 쏟아진 찬 공기가 땅에 부딪혀 퍼지며 만드는 돌풍의 앞머리', ready: true },
  { id: 'convective-cell', scale: 'meso', title: '대류셀 생애주기', lo: 2e3, hi: 2e4, about: '뇌우 하나가 자라고 스러지는 과정', ready: false },
  { id: 'tornado', scale: 'meso', parent: true, title: '토네이도 형성', lo: 200, hi: 2e3, about: '뇌우 아래의 느린 회전이 상승류로 모여 좁고 빠른 소용돌이가 되는 과정', ready: true },
];
export const loadModel = id => import(`./${id}/model.js`).then(m => m.default);
export const loadContent = id => import(`./${id}/content.js`).then(m => m.default);
