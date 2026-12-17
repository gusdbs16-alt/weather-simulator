// 규모와 현상 목록. 규모 경계는 Orlanski (1975, doi:10.1175/1520-0477-56.5.527)를 따른다. 길이 단위 m.
export const SCALES = [
  { id: 'planetary', title: '행성규모', range: '10,000 km 이상', lo: 1e7, hi: 4e7, about: '전 지구 규모의 파동과 순환. 정상파, 초장파, 대기 조석' },
  { id: 'synoptic', title: '종관규모', range: '2,000~10,000 km', lo: 2e6, hi: 1e7, about: '중위도의 이동성 고기압과 저기압, 경압 파동' },
  { id: 'meso', title: '중규모', range: '2~2,000 km', lo: 2e3, hi: 2e6, about: '전선, 태풍, 스콜선, 뇌우와 뇌우에 동반되는 토네이도' },
  { id: 'micro', title: '미규모', range: '2 km 이하', lo: 20, hi: 2e3, about: '먼지회오리, 열기포, 난류' },
];
// ready가 false인 현상은 이름만 보이고 열리지 않는다. lo·hi는 그 현상의 크기다.
// parent: 크기는 한 칸 아래지만 그것을 만드는 현상의 규모에 둔다 (토네이도: 200 m~2 km, 중규모 뇌우에서 생긴다).
export const SIMS = [
  { id: 'rossby-wave', scale: 'planetary', title: '로스비파', lo: 1e7, hi: 4e7, about: '절대와도의 남북 경도에 의해 전파하는 행성규모 파동', ready: true },
  { id: 'cyclone', scale: 'synoptic', title: '온대저기압', lo: 2e6, hi: 1e7, about: '경압 불안정에 의해 발달하는 중위도 저기압', ready: true },
  { id: 'squall-line', scale: 'meso', title: '스콜선과 시어', lo: 2e4, hi: 2e5, about: '선형으로 조직화된 대류계와 하층 시어', ready: false },
  { id: 'mountain-wave', scale: 'meso', title: '산악파와 강풍', lo: 2e4, hi: 2e5, about: '산악에 의한 중력파와 풍하측 강풍', ready: false },
  { id: 'sea-breeze', scale: 'meso', title: '해륙풍', lo: 2e4, hi: 2e5, about: '해륙 온도 차에 의한 국지 순환', ready: false },
  { id: 'gust-front', scale: 'meso', title: '돌풍전선', lo: 2e3, hi: 2e4, about: '뇌우의 하강류에서 유출된 한기의 선단', ready: true },
  { id: 'convective-cell', scale: 'meso', title: '대류셀 생애주기', lo: 2e3, hi: 2e4, about: '단일 대류셀의 발달, 성숙, 소멸 과정', ready: false },
  { id: 'tornado', scale: 'meso', parent: true, title: '토네이도 형성', lo: 200, hi: 2e3, about: '상승류 하부로 수렴하는 회전류의 강화 과정', ready: false },
];
export const loadModel = id => import(`./${id}/model.js`).then(m => m.default);
export const loadContent = id => import(`./${id}/content.js`).then(m => m.default);
