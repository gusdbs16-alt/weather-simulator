// 베타 표류 한 경우를 계산해 JSON으로 낸다 (verify/beta-drift.mjs가 여러 개를 따로 프로세스로 돌린다)
// 사용: node verify/beta_run.mjs '<JSON: {"what":"run","p":{...},"o":{...},"hours":72} | {"what":"conserve"}>'
import * as T from '../tests/beta-drift.mjs';
const a = JSON.parse(process.argv[2]);
if (a.what === 'conserve') console.log(JSON.stringify(T.conserve()));
else { const { s, ...r } = T.run(a.p, a.o || {}, a.hours || 72); console.log(JSON.stringify(r)); }
