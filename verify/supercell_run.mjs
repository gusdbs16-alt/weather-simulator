// 슈퍼셀 계산 하나 (verify/supercell.mjs가 다른 프로세스로 띄운다). 인자: JSON { kind, … }
import * as T from '../tests/supercell.mjs';
const q = JSON.parse(process.argv[2]);
const out = q.kind === 'adapter' ? await T.adapter()
  : q.kind === 'run' ? await T.simulate(q.p, q.opt)
  : q.kind === 'twoD' ? await T.twoD(1800, q.axis)
  : q.kind === 'oneStep' ? await T.oneStep(1800, q.axis, 4, 10)
  : q.kind === 'rest' ? await T.rest(q.shape, 40, 3600, 192)
  : q.kind === 'analytic' ? await T.analytic()
  : null;
if (!out) throw new Error(`모르는 계산: ${q.kind}`);
await T.close();
process.stdout.write(JSON.stringify(out), () => process.exit(0));
