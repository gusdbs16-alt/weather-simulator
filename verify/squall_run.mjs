// 스콜선 계산 하나 (verify/squall-line.mjs가 다른 프로세스로 띄운다). 인자: JSON { dU, q0, … } 또는 { still: true }
import * as T from '../tests/squall-line.mjs';
const q = JSON.parse(process.argv[2]);
if (q.still) process.stdout.write(JSON.stringify(T.still(q)));
else { const r = T.run(q); process.stdout.write(JSON.stringify({ ...T.summary(r.rows, r.move), ok: r.ok, mass: r.mass, water: r.water, neg: r.neg, fixed: r.fixed })); }
