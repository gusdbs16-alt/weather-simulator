// 검증 표가 함께 쓰는 도구: 행, 백분율, Python 호출
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import * as C from '../tests/cases.mjs';
export const row = (name, ref, got, tol, pass) => ({ name, ref, got, tol, pass });
export const pct = (v, r) => `${((v / r - 1) * 100).toFixed(1)} %`;
const cmd = a => process.env.PYTHON ? [process.env.PYTHON, a] : ['conda', ['run', '-n', 'cli', 'python', ...a]];
/** 병렬로 여러 개를 돌릴 때 쓴다. 하나가 CPU 하나만 쓰게 한다 */
export const python = async a => (await promisify(execFile)(...cmd(a.map(String)), { env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' }, maxBuffer: 1 << 28 })).stdout;
let ver; export const pyVersion = () => ver ??= execFileSync(...cmd(['-c', 'import sys, numpy, scipy; print(sys.version.split()[0], numpy.__version__, scipy.__version__)']), { encoding: 'utf8' }).trim();
/** 지도형 모델의 Python 계산 (verify/waves.py) */
export const waves = q => { const i = 'tmp/waves_in.json', o = 'tmp/waves_out.json'; fs.writeFileSync(i, JSON.stringify(q)); execFileSync(...cmd(['verify/waves.py', i, o]), { stdio: 'inherit' }); return JSON.parse(fs.readFileSync(o)); };
/** 중력파와 Ekman 층을 Python 해와 비교한 오차 (verify/analytic.py) */
export const profiles = () => { const gw = C.gravityWave(); fs.writeFileSync('tmp/profiles.json', JSON.stringify({ gw: { x: gw.xs, q: gw.num }, ekman: C.ekman() })); return JSON.parse(execFileSync(...cmd(['verify/analytic.py', 'tmp']), { encoding: 'utf8' }).trim().split('\n').at(-1)); };
