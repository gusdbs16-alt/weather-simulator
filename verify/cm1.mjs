// CM1 r22.0 비교 실행: 이 모델과 같은 사운딩·격자·물리 옵션으로 namelist와 input_sounding을 만들고 서버에서 돌린다.
// CM1은 서버의 tmp/cm1/에 빌드해 두었다 (저장소에 넣지 않음). 결과는 tmp/cm1/runs/<이름>/cm1out.nc
// 비교에 쓰는 CM1은 R_d와 c_p를 이 모델의 값(287, 1004 J/kg/K)으로 바꿔 빌드한 것이다 (verify/cm1_constfix.py, 검토 기록 20261220_cm1-const). 원본은 287.04, 1005.7이다
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** 상수를 맞춘 CM1 (verify/cm1_constfix.py) */
export const ROOT = 'tmp/cm1/cm1r22.0-const/run';
/** 상수를 맞추고 경계층 혼합의 단위도 고친 CM1 (verify/cm1_constfix.py + verify/cm1_pblfix.py, 태풍만 씀) */
export const FIXED = 'tmp/cm1/cm1r22.0-const-rhofix/run';
export const have = (root = ROOT) => fs.existsSync(`${root}/cm1.exe`);

/** namelist의 "키 = 값," 줄을 바꾼다. 없는 키는 오류 */
export function patch(text, kv) {
  for (const [k, v] of Object.entries(kv)) {
    const re = new RegExp(`^(\\s*${k}\\s*=\\s*)[^,\\n]*,`, 'm');
    if (!re.test(text)) throw new Error(`namelist에 ${k}가 없음`);
    text = text.replace(re, `$1${typeof v === 'string' ? v : v},`);
  }
  return text;
}

/** input_sounding (isnd=7): 첫 줄 지면 기압 [hPa], θ [K], q_v [g/kg], 그 아래 z [m], θ, q_v, u, v */
export function soundingText(snd, ps, { u = () => 0, step = 50, top } = {}) {
  const n = snd.z.length, s = Math.round(step / snd.dz), lines = [`${(ps / 100).toFixed(4)} ${snd.th[0].toFixed(5)} ${(snd.qv[0] * 1e3).toFixed(6)}`];
  for (let i = s; i < n; i += s) { if (top && snd.z[i] > top) break; lines.push(`${snd.z[i].toFixed(2)} ${snd.th[i].toFixed(5)} ${(snd.qv[i] * 1e3).toFixed(6)} ${u(snd.z[i]).toFixed(4)} 0.0`); }
  return lines.join('\n') + '\n';
}

/** CM1 형식의 input_sounding을 사운딩 표 { ps [hPa], th, qv [g/kg], rows: [z, θ, q_v] }에서 만든다 (바람 0) */
export const tableText = snd => [`${snd.ps.toFixed(2)} ${snd.th.toFixed(4)} ${snd.qv.toFixed(5)}`, ...snd.rows.map(([z, th, qv]) => `${z.toFixed(4)} ${th.toFixed(4)} ${qv.toFixed(5)} 0.00 0.00`)].join('\n') + '\n';

/** 축대칭 태풍 (명세 10 P5). sst [°C], ck = C_K/C_D. 사운딩은 tableText(DUNION) */
export const typhoonPatch = (sst, ck, cd = 1e-3, days = 12) => ({
  nx: 192, nz: 50, dz: '500.0', dtl: '10.0', timax: (days * 86400).toFixed(1), tapfrq: '3600.0', rstfrq: `-${(days * 86400).toFixed(1)}`, statfrq: '3600.0',
  stretch_z: 0, ptype: 6, eqtset: 2, efall: 0, idiss: 0, rterm: 1, isnd: 7, iinit: 7, horizturb: 1, ipbl: 2,
  l_h: '1000.0', lhref1: '1000.0', lhref2: '1000.0', l_inf: '100.0', v_t: '7.0', fcor: '0.00005',
  irdamp: 1, hrdamp: 1, rdalpha: '3.3333333333e-3', zd: '20000.0', xhd: '100000.0',
  sfcmodel: 1, oceanmodel: 1, cecd: 1, cnstcd: cd.toFixed(6), cnstch: (ck * cd).toFixed(6), cnstcq: (ck * cd).toFixed(6), tsk0: (sst + 273.15).toFixed(2),
  advwenos: 0, ramp_sgs: 0, output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0,
});

/** CM1 실행 디렉터리를 만들고 돌린다 (비동기, 낮은 우선순위). 이미 끝난 실행이 있으면 그대로 쓴다 */
export async function run(name, config, kv, sounding, { threads = 8, root = ROOT, files = {} } = {}) { // root: CM1 빌드 폴더, files: 실행 디렉터리에 더 둘 파일 {이름: Buffer} (지형 등)
  // CM1 기본 namelist의 ramp_sgs = 1은 처음 ramp_time(1800 s) 동안 아격자 난류 계수를 0부터 선형으로 키운다. 이 모델에는 그런 과정이 없으므로 끈다 (검토 기록 20261219_cm1-ramp)
  if (!('ramp_sgs' in kv)) kv = { ...kv, ramp_sgs: 0 };
  const dir = `tmp/cm1/runs/${name}`, nc = `${dir}/cm1out.nc`;
  const key = JSON.stringify({ config, kv, sounding, root, exe: createHash('sha256').update(fs.readFileSync(`${root}/cm1.exe`)).digest('hex'), // 실행 파일이 바뀌면 다시 계산한다
    ...(Object.keys(files).length && { files: Object.entries(files).map(([n, b]) => [n, b.toString('base64')]) }) });
  if (fs.existsSync(nc) && fs.existsSync(`${dir}/key.json`) && fs.readFileSync(`${dir}/key.json`, 'utf8') === key && fs.existsSync(`${dir}/done`)) return nc;
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(root)) if (/\.(TBL|dat|bin|exe)$/.test(f) || f === 'cm1.exe') fs.copyFileSync(path.join(root, f), path.join(dir, f));
  const nl = patch(fs.readFileSync(`${root}/config_files/${config}/namelist.input`, 'utf8'), kv);
  fs.writeFileSync(`${dir}/namelist.input`, nl); fs.writeFileSync(`${dir}/input_sounding`, sounding);
  for (const [n, b] of Object.entries(files)) fs.writeFileSync(`${dir}/${n}`, b);
  fs.writeFileSync(`${dir}/key.json`, key);
  // CM1을 빌드할 때 쓴 netCDF 모듈을 불러온다 (환경 모듈 시스템이 있을 때만. 모듈 이름은 CM1_MODULES로 바꿀 수 있다)
  const mods = `[ -f /etc/profile.d/modules.sh ] && . /etc/profile.d/modules.sh && module load ${process.env.CM1_MODULES || 'gcc/netcdf-4.9.2'};`;
  await promisify(execFile)('bash', ['-c', `${mods} cd ${dir} && OMP_NUM_THREADS=${threads} OMP_STACKSIZE=512M nice -n 10 ./cm1.exe > out.log 2>&1 && touch done`], { maxBuffer: 1 << 24 });
  if (!fs.existsSync(nc)) throw new Error(`CM1 실행 실패: ${dir}/out.log`);
  return nc;
}

/** 2차원 대류셀 (명세 13 C4): 전체 영역 160 km (이 모델은 대칭면을 쓴 반쪽 80 km) */
export const cellPatch = (dx = 500, dt = 3, tmax = 7200) => ({
  nx: Math.round(160e3 / dx), ny: 1, nz: Math.round(20e3 / dx), dx: dx.toFixed(1), dy: dx.toFixed(1), dz: dx.toFixed(1), dtl: dt.toFixed(3),
  timax: tmax.toFixed(1), tapfrq: '60.0', rstfrq: `-${tmax.toFixed(1)}`, statfrq: '60.0',
  cm1setup: 1, sgsmodel: 2, tconfig: 1, ptype: 1, eqtset: 2, efall: 0, idiss: 0, isnd: 7, iwnd: 0, iinit: 1,
  wbc: 3, ebc: 3, sbc: 1, nbc: 1, bbc: 1, tbc: 1, irdamp: 1, hrdamp: 1, zd: '15000.0', xhd: '10000.0', rdalpha: '3.3333333333e-3',
  isfcflx: 0, sfcmodel: 0, ipbl: 0, icor: 0, imove: 0, umove: '0.0', vmove: '0.0', advwenos: 0, idiff: 0, horizturb: 0,
  output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0,
});

/** BF02 포화 중립 습윤 기포 (명세 12 M7): 반쪽 영역 10 km × 10 km, 왼쪽 벽이 대칭면 (CM1 isnd=4, iinit=4가 x = 0에 기포를 둔다) */
export const bf02Patch = (dx = 100, tmax = 1000) => ({
  nx: Math.round(10e3 / dx), ny: 1, nz: Math.round(10e3 / dx), dx: dx.toFixed(1), dy: dx.toFixed(1), dz: dx.toFixed(1), dtl: '1.000',
  timax: tmax.toFixed(1), tapfrq: '100.0', rstfrq: `-${tmax.toFixed(1)}`, statfrq: '100.0',
  cm1setup: 0, ptype: 6, v_t: '0.0', eqtset: 2, efall: 0, idiss: 0, isnd: 4, iwnd: 0, iinit: 4, iorigin: 1,
  hadvordrs: 5, vadvordrs: 5, hadvordrv: 5, vadvordrv: 5, advwenos: 0, idiff: 0, horizturb: 0, ipbl: 0,
  wbc: 3, ebc: 3, sbc: 1, nbc: 1, bbc: 1, tbc: 1, irdamp: 0, hrdamp: 0,
  isfcflx: 0, sfcmodel: 0, icor: 0, imove: 0, umove: '0.0', vmove: '0.0',
  output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0,
});

/** 산악파 (명세 19 W6~W8): 660 × 96, Δx = 500 m, Δζ = 250 m. 아격자 난류와 명시 확산 없음, 지형은 perts.dat (itern = 4)에서 읽는다 */
export const mountainPatch = (hours = 6, dt = 4) => ({
  nx: 660, ny: 1, nz: 96, dx: '500.0', dy: '500.0', dz: '250.0', dtl: dt.toFixed(3), timax: (hours * 3600).toFixed(1), tapfrq: '600.0', rstfrq: `-${(hours * 3600).toFixed(1)}`, statfrq: '600.0',
  cm1setup: 0, imoist: 0, hadvordrs: 5, vadvordrs: 5, hadvordrv: 5, vadvordrv: 5, advwenos: 0, advwenov: 0, idiff: 0, icor: 0, lspgrad: 0,
  wbc: 2, ebc: 2, sbc: 1, nbc: 1, bbc: 1, tbc: 1, irdamp: 1, hrdamp: 1, zd: '12000.0', xhd: '50000.0', rdalpha: '3.3333333333e-3', isnd: 7, iwnd: 0, itern: 4, iinit: 0, iorigin: 2, umove: '0.0', vmove: '0.0',
  stretch_x: 0, stretch_z: 0, ztop: '24000.0', output_format: 2, output_filetype: 1, output_dbz: 0, output_tke: 0, output_km: 0, output_kh: 0, output_sws: 0, output_svs: 0, output_sps: 0, output_srs: 0, output_sgs: 0, output_sus: 0, output_shs: 0,
});
