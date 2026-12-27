// record_building-wind.mjs의 기록을 화면용으로 줄인다 → web/data/bw/play-<조합>.i8z, web/data/bw/play.json
// 사용: node scripts/pack_building-wind.mjs <기록 폴더> <조합> [장면 간격 s]
import fs from 'node:fs';
import path from 'node:path';
import { packPlay, unpackPlay, playSize } from '../web/sims/building-wind/frame.js';
import { gzipSync } from 'node:zlib';
const [, , dir, name, every = '0.5'] = process.argv, h = JSON.parse(fs.readFileSync(path.join(dir, name + '.json'))), b = fs.readFileSync(path.join(dir, name + '.f32')), all = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
const len = 2 * h.nx * (h.ny + h.nz), skip = Math.round(+every / h.every), nf = Math.floor((h.nf - 1) / skip) + 1, frame = f => all.subarray(f * len, (f + 1) * len);
if (all.length !== len * h.nf) throw new Error(`기록의 길이 ${all.length} ≠ ${len * h.nf}`);
const { s0 } = JSON.parse(fs.readFileSync(`web/data/bw/${name}.json`)), { m, data } = packPlay(Array.from({ length: nf }, (_, f) => frame(f * skip)), h), gz = gzipSync(data, { level: 9 });
const meta = { nf, every: skip * h.every, from: h.from, dt: h.dt, nx: h.nx, ny: h.ny, nz: h.nz, m, cfl: +Math.max(h.worst.cfl, h.worst.diff).toFixed(2), bytes: gz.length };
// 확인: 줄인 값과 원래 값의 차, 장면 사이를 직선으로 이은 값과 실제 계산값의 차 (평가 고도의 풍속, S₀의 배수)
let q = 0; const np = h.nx * h.ny, d = unpackPlay(meta); let e2 = 0, e2max = 0, n2 = 0, s2 = 0; const got = [];
for (let f = 0; f < nf; f++) got.push(Float32Array.from(d.next(data.subarray(f * playSize(h), (f + 1) * playSize(h)))));
for (let f = 0; f < nf; f++) { const a = frame(f * skip); for (let i = 0; i < len; i++) q = Math.max(q, Math.abs(a[i] - got[f][i])); }
for (let f = 0; f + 1 < h.nf; f++) if (f % skip) { const f0 = Math.floor(f / skip), w = f / skip - f0, a = frame(f), p = got[f0], r = got[f0 + 1]; if (!r) continue; for (let i = 0; i < np; i++) { const x = Math.hypot(a[i], a[np + i]), y = Math.hypot(p[i] * (1 - w) + r[i] * w, p[np + i] * (1 - w) + r[np + i] * w), z = Math.abs(x - y) / s0; e2 += z * z; n2++; e2max = Math.max(e2max, z); s2 += (x / s0) ** 2; } }
console.log(JSON.stringify({ meta, raw: data.length, quant_ms: +q.toFixed(3), interp_rms: n2 ? +Math.sqrt(e2 / n2).toFixed(4) : null, interp_max: +e2max.toFixed(3), rmsS: n2 ? +Math.sqrt(s2 / n2).toFixed(3) : null }));
fs.writeFileSync(`web/data/bw/play-${name}.i8z`, gz); const F = 'web/data/bw/play.json', all2 = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F)) : {}; all2[name] = meta; fs.writeFileSync(F, JSON.stringify(all2));
