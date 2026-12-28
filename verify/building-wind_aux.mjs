// 명세 22b의 작은 시험 한 건: W2 (보조 응력만의 가속도, kind: random | log), W4 (kind: inlet), W4d (flux), W5 (mirror), W5b (slide). 사용: node verify/building-wind_aux.mjs '{"kind":"log","dir":45}'
// 다른 계산의 저장된 결과가 무효가 되지 않도록 building-wind_run.mjs와 나누어 둔다
import * as T from '../tests/building-wind.mjs';
const q = JSON.parse(process.argv[2]);
process.stdout.write(JSON.stringify(await ({ inlet: T.inlet, mirror: T.mirror, flux: T.inletFlux, slide: T.slide }[q.kind] ?? T.auxiliary)(q))); process.exit(0);
