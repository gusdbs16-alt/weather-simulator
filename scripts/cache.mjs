// 오래 걸리는 계산의 결과를 tmp/verify-cache/에 두고, 입력이 모두 같을 때만 다시 쓴다.
// 입력 = 계산에 쓰인 파일의 내용(정적 import를 끝까지 따라감) + 인자 + 실행 환경의 버전. 브랜치나 커밋, 시각으로 판단하지 않는다.
// 실패한 계산은 저장하지 않는다. --fresh를 주면 저장된 값을 읽지 않고 모두 다시 계산한다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..'), sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const DIR = path.join(root, 'tmp/verify-cache');
export const log = { used: [], made: [] }; // 이번 실행에서 다시 쓴 것과 새로 계산한 것

/** 파일들과 그 파일이 정적으로 import하는 모든 파일 (저장소 기준 경로, 정렬) */
export function closure(files) {
  const seen = new Set(), go = f => {
    f = path.resolve(root, f); if (seen.has(f)) return; seen.add(f); if (!/\.m?js$/.test(f)) return;
    const t = fs.readFileSync(f, 'utf8');
    if (/^(?!\s*(\/\/|\*)).*\bimport\(/m.test(t)) throw new Error(`${path.relative(root, f)}: 동적 import는 따라갈 수 없어 결과를 재사용할 수 없음`);
    for (const m of t.matchAll(/^\s*(?:import|export)\b[^'"]*?['"](\.[^'"]+)['"]/gm)) go(path.resolve(path.dirname(f), m[1]));
  };
  files.forEach(go); return [...seen].map(f => path.relative(root, f)).sort();
}

/** 계산 하나. need: {files, args, env}. compute는 JSON으로 저장할 수 있는 값을 돌려준다 */
export async function memo(name, { files, args = null, env = null }, compute, { fresh = process.argv.includes('--fresh'), dir = DIR } = {}) {
  const inputs = { files: Object.fromEntries(closure(files).map(f => [f, sha(fs.readFileSync(path.join(root, f)))])), args, env, node: process.version, arch: `${process.platform}-${process.arch}` };
  const file = path.join(dir, `${name}-${sha(JSON.stringify(inputs)).slice(0, 24)}.json`);
  if (!fresh && fs.existsSync(file)) try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (JSON.stringify(c.inputs) === JSON.stringify(inputs)) { log.used.push({ name, made: c.made, seconds: c.seconds }); return c.value; } } catch { /* 깨진 파일은 다시 계산한다 */ }
  const t0 = performance.now(), text = JSON.stringify(await compute()); if (text === undefined) throw new Error(`${name}: 저장할 값이 없음`);
  const c = { made: new Date().toISOString(), seconds: Math.round((performance.now() - t0) / 1000), inputs, value: JSON.parse(text) };
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file + `.${process.pid}`, JSON.stringify(c)); fs.renameSync(file + `.${process.pid}`, file);
  log.made.push({ name, made: c.made, seconds: c.seconds }); return c.value;
}
