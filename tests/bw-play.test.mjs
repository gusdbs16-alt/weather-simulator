// 빌딩풍의 순간 바람 기록: 줄이고 푼 값의 차, 화면이 믿는 조합 목록(PLAY)과 저장된 파일의 일치
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { PLAY } from '../web/sims/building-wind/model.js';
import { packPlay, unpackPlay, playSize } from '../web/sims/building-wind/frame.js';

test('빌딩풍 재생: 줄인 값과 원래 값의 차가 간격의 절반 이하', () => {
  const h = { nx: 5, ny: 4, nz: 3 }, n = playSize(h), fr = Array.from({ length: 7 }, (_, f) => Float32Array.from({ length: n }, (_, i) => 12 * Math.sin(i * 1.7 + f * 0.9) * (i < 20 ? 1 : 0.3)));
  const { m, data } = packPlay(fr, h), un = unpackPlay({ ...h, m });
  fr.forEach((a, f) => { const b = un.next(data.subarray(f * n, (f + 1) * n)); a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= Math.max(...m) / 254 * 1.001, `장면 ${f}, ${i}: ${x} ≠ ${b[i]}`)); });
});
test('빌딩풍 재생: 목록과 파일이 맞고, 장면 수와 길이가 맞고, 건물 안의 바람은 0', () => {
  const J = JSON.parse(fs.readFileSync('web/data/bw/play.json')); assert.deepEqual(Object.keys(J).sort(), Object.keys(PLAY).sort());
  for (const [name, h] of Object.entries(J)) {
    const gz = fs.readFileSync(`web/data/bw/play-${name}.i8z`), d = gunzipSync(gz), n = playSize(h); assert.equal(gz.length, h.bytes); assert.equal(d.length, n * h.nf); assert.equal((h.nf - 1) * h.every, PLAY[name]);
    const j = JSON.parse(fs.readFileSync(`web/data/bw/${name}.json`)), un = unpackPlay(h), H = +name.match(/-h(\d+)/)[1], W = +name.match(/-w(\d+)/)[1]; assert.deepEqual([h.nx, h.ny, h.nz], [j.nx, j.ny, j.sec.nz]);
    for (let f = 0; f < h.nf; f++) { const a = un.next(d.subarray(f * n, (f + 1) * n)); if (f % 40) continue;
      if (name.startsWith('single')) for (let b = 0; b < h.ny; b++) for (let i = 0; i < h.nx; i++) if (Math.abs(j.x0 + i * j.h) < 16 && Math.abs(j.y0 + b * j.h) < W / 2 - 4) assert.equal(a[i + h.nx * b], 0, `${H} m 건물 안의 바람`);
    }
  }
});
