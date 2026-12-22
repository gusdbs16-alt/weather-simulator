// 첫 화면 그림의 저장 형식 (scripts/snapshot_one.mjs가 쓰고 ui/home.js가 읽는다).
// 장을 최대 절댓값 m으로 나누어 16비트(±32767) 또는 8비트(±127) 정수로 저장한다.
// 계산 영역 밖처럼 값이 없는 칸(NaN)은 m에서 빼고, 정상 값이 쓰지 않는 가장 작은 정수(−32768, −128)로 저장해 읽을 때 NaN으로 되돌린다.
const FULL = { 16: 32767, 8: 127 }, HOLE = { 16: -32768, 8: -128 }, KIND = { 16: Int16Array, 8: Int8Array };

/** Float 배열 → { m, b, d(base64) }. NaN이 없으면 이전 형식과 같은 결과 */
export function pack(a, b = 16) {
  let m = 0; for (const v of a) if (v === v) m = Math.max(m, Math.abs(v));
  m = +m.toPrecision(6) * (1 + 1e-5) || 1;
  const q = KIND[b].from(a, v => v === v ? Math.round(v / m * FULL[b]) : HOLE[b]), u = new Uint8Array(q.buffer);
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return { m, b, d: btoa(s) };
}

/** { m, b, d } → Float32Array */
export function unpack(f) {
  const b = Uint8Array.from(atob(f.d), c => c.charCodeAt(0)), bits = f.b === 16 ? 16 : 8, q = new KIND[bits](b.buffer), o = new Float32Array(q.length), s = f.m / FULL[bits], hole = HOLE[bits];
  for (let i = 0; i < q.length; i++) o[i] = q[i] === hole ? NaN : q[i] * s;
  return o;
}
