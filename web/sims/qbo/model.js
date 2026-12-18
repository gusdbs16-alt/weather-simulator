// 준2년 진동 탭의 조절값과 진단. 물리는 physics.js (명세 docs/specs/18-qbo.md)
// 화면은 시간–고도 단면: 가로축이 시간(매월 끝의 ū), 세로축이 고도다.
import { Qbo, A0, YEAR, MONTH, Z0 } from './physics.js';

const YEARS = 20, NM = YEARS * 12;

export default {
  id: 'qbo', kind: 'section',
  params: [
    { key: 'Ar', label: '파의 운동량 플럭스 A (기본값에 대한 배수)', unit: '배', fmt: v => `${v.toFixed(2)}배`, sub: p => `대류권계면에서 단위 질량당 ${(p.Ar * A0 * 1e3).toFixed(1)}×10⁻³ m²/s²`, min: 0.5, max: 2, step: 0.25, def: 1 },
    { key: 'c', label: '두 파의 위상속도 크기 c', unit: 'm/s', min: 20, max: 35, step: 5, def: 30 },
    { key: 'west', label: '서진파를 포함 (해제하면 동진파 하나)', type: 'bool', def: true },
  ],
  view: { x: [0, YEARS], z: [17, 35], unit: 1, ratio: 0.42, vec: ['u', 'u'], xlabel: '시간 (년)', zlabel: '고도 (km)', xstep: 2, zstep: 3, where: (x, z) => `${x.toFixed(1)}년, 고도 ${z.toFixed(1)} km` },
  tMax: YEARS * YEAR,
  make(p, o = {}) {
    const s = new Qbo({ A: p.Ar * A0, c: p.c, west: p.west, months: NM, ...o });
    s.grid = () => ({ nx: NM, nz: s.K, xc: Float64Array.from({ length: NM }, (_, i) => (i + 1) * MONTH / YEAR), zc: Float64Array.from(s.zc, z => (Z0 + z) / 1000) });
    s.field = name => {
      if (name === 'u') { const o = new Float32Array(NM * s.K); o.set(s.hist); return o; }
      throw new Error('없는 장: ' + name);
    };
    s.move = () => {}; // 입자 없음
    s.onsets = []; s.prev = { st: 0, tz: 0, v: s.at(8e3) };
    return s;
  },
  seed() { return { x: 0, z: 0, tag: 0 }; },
  diag(s) {
    // 25 km 서풍 시작(−2 m/s 이하에서 +2 m/s 이상으로)의 간격을 화면에서 따로 센다 (명세의 정의와 같음, 프레임 간격의 해상도)
    const v = s.at(8e3), q = s.prev;
    if (q.v < 0 && v >= 0) q.tz = s.t; if (v <= -2) q.st = -1; if (q.st === -1 && v >= 2) { s.onsets.push(q.tz); q.st = 1; }
    q.v = v; const o = s.onsets, P = o.length > 1 ? (o.at(-1) - o.at(-2)) / MONTH : NaN;
    return { u20: s.at(3e3), u25: v, u30: s.at(13e3), leak: 100 * s.leak(), P };
  },
  note(s) { return `운동량 수지의 상대 오차 ${s.budget().toExponential(1)}, 25 km 바람 ${s.at(8e3).toFixed(1)} m/s`; },
  stop: () => null,
};
