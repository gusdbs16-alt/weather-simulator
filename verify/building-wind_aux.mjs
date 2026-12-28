// 명세 22b의 W2 한 건 (보조 응력만의 가속도). 사용: node verify/building-wind_aux.mjs '{"kind":"random"}' | '{"kind":"log","dir":45}'
// 다른 계산의 저장된 결과가 무효가 되지 않도록 building-wind_run.mjs와 나누어 둔다
import * as T from '../tests/building-wind.mjs';
process.stdout.write(JSON.stringify(await T.auxiliary(JSON.parse(process.argv[2])))); process.exit(0);
