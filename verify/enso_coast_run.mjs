// 실제 해안선의 엘니뇨: 긴 계산 하나를 프로세스 하나로 돌린다. node verify/enso_coast_run.mjs <함수> '<인자 배열 JSON>'
import * as T from '../tests/enso_coast.mjs';
const [f, a = '[]'] = process.argv.slice(2), t = performance.now(), r = await T[f](...JSON.parse(a)); console.log(JSON.stringify({ f, a: JSON.parse(a), s: Math.round((performance.now() - t) / 1000), r }));
