// 매 변경마다 돌리는 빠른 검사 (V1 부품, V2 보존, V5 물리 일관성). 기준은 docs/specs에 미리 적은 값
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from './cases.mjs';
const below = (v, max, what) => assert.ok(v <= max, `${what}: ${v} > ${max}`);

test('음파 정상파: 한 주기 뒤 진폭 오차 0.5 % 이하', () => { const r = C.soundWave(64); below(Math.abs(r.amp - r.expect), 0.005, '진폭'); });
test('격자 두 칸 음파 잡음은 자라지 않고 사라진다', () => below(C.acousticNoise(), 1, '처음 10 Pa 대비'));
test('음파 쿠랑 수가 한계를 넘는 설정은 거부한다', () => assert.throws(() => C.unstableSetup()));
test('선형 중력파: 푸리에 해와 L2 오차 5 % 이하', () => below(C.gravityWave().err, 0.05, 'L2'));
test('Lamb–Oseen 소용돌이 감쇠: 최대 접선풍 오차 2 % 이하', () => below(C.lambOseen().err, 0.02, '최대 접선풍'));
test('강체 회전 유지', () => { const r = C.solidBody(); below(r.err, 1e-3, '접선풍'); below(r.uw, 1e-3, '2차 순환'); });
test('선형 Ekman 층: 연직 분포 오차 5 % 이하', () => { const r = C.ekman(); below(r.errU, 0.05, 'u'); below(r.errV, 0.05, 'v'); });
for (const [n, a] of [['평면', ['slab']], ['축대칭', ['cyl']], ['지형', ['slab', x => 800 / (1 + ((x - 6400) / 1500) ** 2)]]])
  test(`닫힌 영역 보존 (${n}): 질량, 온위, 각운동량이 반올림 오차 수준`, () => {
    const r = C.closedConservation(...a); assert.ok(r.ke > 1e6, '흐름이 생겨야 의미 있는 시험');
    below(r.mass, 1e-12, '질량'); below(r.theta, 1e-12, '온위'); below(r.ang, 1e-12, '각운동량'); if (n === '축대칭') below(r.over, 0.01, '각운동량 상한'); if (n === '평면') below(r.sym, 1e-8, '좌우 대칭 [K]');
  });
test('안정층 정지 대기는 평지와 산 위에서 정지를 유지', () => { below(C.restState(null), 1e-9, '평지'); below(C.restState(x => 1500 / (1 + ((x - 10000) / 2000) ** 2)), 1e-9, '지형'); });
test('밀도류 200 m: 전선 위치가 기준해 REFC의 4 % 안', () => below(Math.abs(C.straka(200).front / 15537 - 1), 0.04, '전선'));
