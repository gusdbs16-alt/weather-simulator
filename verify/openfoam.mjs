// OpenFOAM v2412 비교 계산 (명세 22의 B6): 이 모델과 같은 영역, 배치, 지면 거칠기, 유입(선행 영역의 면)으로 사례 폴더를 만들고 서버에서 돌린다.
// 기본 격자는 이 모델의 격자와 같고, 건물 둘레의 상자를 모든 방향으로 한 번 나눈다 (수평 2 m, 지면 근처 연직 0.5 m).
// OpenFOAM은 서버의 conda 환경에 설치해 두었다 (저장소에 넣지 않음). 결과는 tmp/openfoam/<이름>/
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const ROOT = 'tmp/openfoam';
/** OpenFOAM 환경을 여는 셸 명령 */
const ACT = process.env.FOAM_ACTIVATE || 'source "$HOME/miniforge3/etc/profile.d/conda.sh" && conda activate openfoam';
const sh = (cmd, cwd, env = {}) => promisify(execFile)('bash', ['-c', `${ACT} && ${cmd}`], { cwd, maxBuffer: 1 << 26, env: { ...process.env, ...env } });
export const have = async () => { try { await sh('command -v pimpleFoam blockMesh refineMesh subsetMesh > /dev/null', '.'); return true; } catch { return false; } };
export const version = async () => (await sh('echo $WM_PROJECT_VERSION', '.')).stdout.trim();

const head = (cls, obj, loc = '') => `FoamFile { version 2.0; format ascii; class ${cls}; ${loc ? `location "${loc}"; ` : ''}object ${obj}; }\n`;
const v3 = a => `(${a.map(x => +x.toFixed(6)).join(' ')})`;
/** 간격 배열을 blockMesh의 구간별 늘림으로: 같은 간격이 이어지는 구간과 변하는 구간으로 나눈다. [길이 비, 칸 수 비, 끝 칸/첫 칸] */
export function grading(d) {
  const L = d.reduce((a, b) => a + b), runs = []; let i = 0;
  while (i < d.length) {
    const same = j => Math.abs(d[j] / d[j - 1] - 1) < 1e-9; let j = i + 1;
    if (j < d.length && same(j)) { while (j < d.length && same(j)) j++; } else { while (j < d.length && !same(j) && !(j + 1 < d.length && same(j + 1))) j++; }
    runs.push(d.slice(i, j)); i = j;
  }
  return '( ' + runs.map(r => `(${(r.reduce((a, b) => a + b) / L).toFixed(9)} ${(r.length / d.length).toFixed(9)} ${(r[r.length - 1] / r[0]).toFixed(6)})`).join(' ') + ' )';
}

/**
 * 사례 폴더를 쓴다.
 * s: 이 모델의 표 (physics.js setup()의 결과, 본 영역), q: { fx, fy (구동력 m/s²), uc (초기 풍속), box: [x0, y0, x1, y1, z1] (세분 상자), tEnd, t0 (평균 시작), dtMax, pts (표본점 [[x, y, z], …]), pts3 (시간 평균 바람을 끝에 한 번 뽑을 점. 명세 22d), sample (표본 간격 s) }
 * 유입 자료(constant/boundaryData/inlet)는 inflow()가 따로 쓴다
 */
export function writeCase(dir, s, q) {
  const ck = +((s.cs ** 2 * Math.sqrt(1.048)) ** (2 / 3)).toFixed(6); // c_s² = Ck (Ck/Ce)^½, Ce = 1.048
  const { nx, ny, nz } = s, x0 = s.xf[0], x1 = s.xf[nx], y0 = s.yf[0], y1 = s.yf[ny], z1 = s.zf[nz], W = (f, t) => { fs.mkdirSync(path.dirname(`${dir}/${f}`), { recursive: true }); fs.writeFileSync(`${dir}/${f}`, t); };
  W('system/blockMeshDict', `${head('dictionary', 'blockMeshDict')}
scale 1;
vertices ( ${[[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(v3).join(' ')} );
blocks ( hex (0 1 2 3 4 5 6 7) (${nx} ${ny} ${nz}) simpleGrading ( ${grading(s.dx)} ${grading(s.dy)} ${grading(s.dz)} ) );
boundary (
  inlet { type patch; faces ((0 4 7 3)); }
  outlet { type patch; faces ((1 2 6 5)); }
  south { type cyclic; neighbourPatch north; faces ((0 1 5 4)); }
  north { type cyclic; neighbourPatch south; faces ((3 7 6 2)); }
  ground { type wall; faces ((0 3 2 1)); }
  top { type patch; faces ((4 5 6 7)); }
  buildings { type wall; faces (); }
);
`);
  const [bx0, by0, bx1, by1, bz1] = q.box;
  W('system/topoSetDict.box', `${head('dictionary', 'topoSetDict')}
actions ( { name box; type cellSet; action new; source boxToCell; box ${v3([bx0, by0, -1])} ${v3([bx1, by1, bz1])}; } );
`);
  W('system/refineMeshDict', `${head('dictionary', 'refineMeshDict')}
set box;
coordinateSystem global;
globalCoeffs { tan1 (1 0 0); tan2 (0 1 0); }
directions ( tan1 tan2 normal );
useHexTopology yes;
geometricCut no;
writeMesh no;
`);
  W('system/topoSetDict.fluid', `${head('dictionary', 'topoSetDict')}
actions (
  { name fluid; type cellSet; action new; source boxToCell; box (-1e5 -1e5 -1e5) (1e5 1e5 1e5); }
${s.boxes.map(b => `  { name fluid; type cellSet; action subtract; source boxToCell; box ${v3([b.x0, b.y0, -1])} ${v3([b.x1, b.y1, b.h])}; }`).join('\n')}
);
`);
  const wall = z0 => `{ type atmNutUWallFunction; z0 uniform ${z0}; value uniform 0; }`, cyc = '"(south|north)" { type cyclic; }';
  W('0.orig/U', `${head('volVectorField', 'U')}
dimensions [0 1 -1 0 0 0 0];
internalField uniform (${q.uc} 0 0);
boundaryField {
  inlet { type timeVaryingMappedFixedValue; offset (0 0 0); setAverage off; mapMethod nearest; value uniform (${q.uc} 0 0); }
  outlet { type inletOutlet; inletValue uniform (0 0 0); value uniform (${q.uc} 0 0); }
  ${cyc}
  ground { type noSlip; }
  buildings { type noSlip; }
  top { type slip; }
}
`);
  W('0.orig/p', `${head('volScalarField', 'p')}
dimensions [0 2 -2 0 0 0 0];
internalField uniform 0;
boundaryField {
  inlet { type zeroGradient; }
  outlet { type fixedValue; value uniform 0; }
  ${cyc}
  "(ground|buildings|top)" { type zeroGradient; }
}
`);
  W('0.orig/nut', `${head('volScalarField', 'nut')}
dimensions [0 2 -1 0 0 0 0];
internalField uniform 0;
boundaryField {
  "(inlet|outlet|top)" { type calculated; value uniform 0; }
  ${cyc}
  ground ${wall(s.z0g)}
  buildings ${wall(s.z0b)}
}
`);
  W('constant/transportProperties', `${head('dictionary', 'transportProperties')}\ntransportModel Newtonian;\nnu 1.5e-05;\n`);
  W('constant/turbulenceProperties', `${head('dictionary', 'turbulenceProperties')}
simulationType LES;
// 아격자 모형을 이 모델과 맞춘다: ν_t = (c_s Δ)²|S|에서 c_s² = Ck (Ck/Ce)^½, Δ = min(셀의 가장 긴 변, (κ/c_s) × 벽 거리).
// maxDeltaxyz는 셀 중심에서 면 중심까지의 가장 먼 거리이므로 계수 2를 곱해 변의 길이로 만든다
LES {
  LESModel Smagorinsky; turbulence on; printCoeffs on;
  SmagorinskyCoeffs { Ck ${ck}; Ce 1.048; }
  kappa 0.4;
  delta Prandtl;
  PrandtlCoeffs { delta maxDeltaxyz; maxDeltaxyzCoeffs { deltaCoeff 2; } Cdelta ${s.cs}; }
}
`);
  W('constant/fvOptions', `${head('dictionary', 'fvOptions')}
drive { type vectorSemiImplicitSource; selectionMode all; volumeMode specific; sources { U ((${q.fx} ${q.fy} 0) 0); } }
`);
  W('system/fvSchemes', `${head('dictionary', 'fvSchemes')}
ddtSchemes { default backward; }
gradSchemes { default Gauss linear; }
divSchemes { default none; div(phi,U) Gauss LUST grad(U); div((nuEff*dev2(T(grad(U))))) Gauss linear; }
laplacianSchemes { default Gauss linear corrected; }
interpolationSchemes { default linear; }
snGradSchemes { default corrected; }
wallDist { method meshWave; }
`);
  W('system/fvSolution', `${head('dictionary', 'fvSolution')}
solvers {
  p { solver GAMG; smoother GaussSeidel; tolerance 1e-6; relTol 0.01; }
  pFinal { $p; relTol 0; }
  "(U|UFinal)" { solver PBiCGStab; preconditioner DILU; tolerance 1e-8; relTol 0; }
}
PIMPLE { nOuterCorrectors 1; nCorrectors 2; nNonOrthogonalCorrectors 0; pRefCell 0; pRefValue 0; }
`);
  W('system/decomposeParDict', `${head('dictionary', 'decomposeParDict')}\nnumberOfSubdomains ${q.np};\nmethod scotch;\n`);
  W('system/controlDict', `${head('dictionary', 'controlDict')}
application pimpleFoam;
startFrom latestTime;
startTime 0;
stopAt endTime;
endTime ${q.tEnd};
deltaT ${q.dtMax};
adjustTimeStep yes;
maxCo 0.8;
maxDeltaT ${q.dtMax};
writeControl adjustable;
writeInterval ${q.tEnd};
purgeWrite 1;
writeFormat binary;
writePrecision 8;
timePrecision 8;
runTimeModifiable no;
libs (atmosphericModels);
functions {
  pts {
    type sets; libs (sampling); writeControl adjustable; writeInterval ${q.sample}; timeStart ${q.t0};
    interpolationScheme cellPoint; setFormat raw; fields (U);
    sets { p { type cloud; axis xyz; points ( ${q.pts.map(v3).join(' ')} ); } }
  }${q.pts3 ? `
  avg { type fieldAverage; libs (fieldFunctionObjects); timeStart ${q.t0}; writeControl writeTime; fields ( U { mean on; prime2Mean off; base time; } ); }
  vol {
    type sets; libs (sampling); writeControl writeTime; timeStart ${q.t0};
    interpolationScheme cellPoint; setFormat raw; fields (UMean);
    sets { q { type cloud; axis xyz; points ( ${q.pts3.map(v3).join('\n')} ); } }
  }` : ''}
}
`);
}

/**
 * 유입 자료: 이 모델의 선행 영역 면을 OpenFOAM의 timeVaryingMappedFixedValue 형식으로 쓴다.
 * file: 면의 시간열 (Float32, 표본마다 u, v, w 각 NY·NZ개), s: 본 영역의 표, dtS: 표본 간격 [s]
 * v는 y 면, w는 z 면의 값이므로 양쪽 면의 평균으로 점(칸의 중심)의 값을 만든다 (명세 22b '유입의 결함'). y는 주기, 윗면의 w는 0
 */
export function inflow(dir, file, s, dtS) {
  const { ny, nz } = s, NP = ny * nz, d = `${dir}/constant/boundaryData/inlet`, fd = fs.openSync(file, 'r'), n = fs.fstatSync(fd).size / (12 * NP), buf = Buffer.alloc(12 * NP);
  fs.mkdirSync(d, { recursive: true }); const pts = []; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) pts.push(v3([s.xf[0], s.yc[j], s.zc[k]]));
  fs.writeFileSync(`${d}/points`, `${NP}\n(\n${pts.join('\n')}\n)\n`);
  for (let i = 0; i < n; i++) {
    fs.readSync(fd, buf, 0, 12 * NP, 12 * NP * i); const a = new Float32Array(buf.buffer, buf.byteOffset, 3 * NP), L = new Array(NP);
    for (let q = 0; q < NP; q++) { const j = q % ny, v = 0.5 * (a[NP + q] + a[NP + q - j + (j + 1) % ny]), w = 0.5 * (a[2 * NP + q] + (q + ny < NP ? a[2 * NP + q + ny] : 0)); L[q] = `(${a[q].toFixed(4)} ${v.toFixed(4)} ${w.toFixed(4)})`; }
    const t = +(i * dtS).toFixed(6); fs.mkdirSync(`${d}/${t}`, { recursive: true }); fs.writeFileSync(`${d}/${t}/U`, `${NP}\n(\n${L.join('\n')}\n)\n`);
  }
  fs.closeSync(fd); return n;
}

/** 격자를 만들고 병렬로 돌린다. 끝난 사례는 다시 돌리지 않는다 (postProcessing/done) */
export async function run(dir, np, logU = null) {
  if (fs.existsSync(`${dir}/done`)) return;
  const step = (cmd, log) => sh(`${cmd} > log.${log} 2>&1`, dir);
  if (!fs.existsSync(`${dir}/processor0`)) {
    await sh('rm -rf 0 constant/polyMesh && cp -r 0.orig 0', dir);
    await step('blockMesh', 'blockMesh');
    await step('topoSet -dict system/topoSetDict.box', 'topoSet.box'); await step('refineMesh -dict system/refineMeshDict -overwrite', 'refineMesh');
    await step('topoSet -dict system/topoSetDict.fluid', 'topoSet.fluid'); await step('subsetMesh fluid -patch buildings -overwrite', 'subsetMesh');
    await step('checkMesh', 'checkMesh');
    if (logU) await step(`setExprFields -field U -expression "${logU}"`, 'setExprFields');
    await step('decomposePar', 'decomposePar');
  }
  // conda의 OpenFOAM은 MPI용 libPstream을 찾지 못하고 병렬 기능이 없는 것을 읽으므로, 풀이 프로그램에만 MPI용을 먼저 읽힌다
  const mpi = '$(find "$FOAM_LIBBIN" -mindepth 2 -name libPstream.so ! -path "*/dummy/*" | head -1)';
  await step(`mpirun -np ${np} env LD_PRELOAD="${mpi}" pimpleFoam -parallel`, 'pimpleFoam');
  fs.writeFileSync(`${dir}/done`, new Date().toISOString() + '\n');
}
