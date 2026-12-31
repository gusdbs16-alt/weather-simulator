/** 다른 고도의 비교에 쓰는 층 번호 (명세 22d): 고도 10 m, H/2, H − 2 m, H + 6 m, 1.25H에 가장 가까운 셀 중심 (같은 거리면 아래). roof: 지붕에 닿은 첫 층 (값만 적음) */
export function levels3(zc, H) {
  const near = z => zc.reduce((b, v, k) => Math.abs(v - z) < Math.abs(zc[b] - z) - 1e-6 ? k : b, 0);
  return { test: [10, H / 2, H - 2, H + 6, 1.25 * H].map(near), roof: near(H + 2) };
}
