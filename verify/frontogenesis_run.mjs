// 전선 형성 한 경우를 계산해 JSON으로 낸다 (verify/frontogenesis.mjs가 여러 개를 따로 프로세스로 돌린다)
// 사용: node verify/frontogenesis_run.mjs '<JSON: {"UH":20,"th":1,"o":{...}}>'
import { run } from '../tests/frontogenesis.mjs';
const a = JSON.parse(process.argv[2]);
console.log(JSON.stringify(run(a.UH, a.th, a.o || {})));
