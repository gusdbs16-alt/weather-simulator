"""CM1 r22.0의 건조 공기 기체 상수와 정압 비열을 이 모델의 값으로 바꾼다 (명세 12 '상수', 검토 기록 20261220_cm1-const).

CM1의 기본값은 R_d = 287.04, c_p = 1005.7 J/kg/K이고 (constants.F의 set_constants, testcase가 4, 5가 아닐 때), 이 모델은
R_d = 287, c_p = 1004 J/kg/K를 쓴다. 같은 θ(z), q_v(z) 사운딩에서도 κ = R_d/c_p가 0.16 % 달라 기온, 포화 혼합비, 응결에 따른 θ의 증가가
조금씩 달라진다. c_v = c_p − R_d와 나머지 상수는 CM1이 이 두 값에서 구한다. R_v, c_pv, c_pl, L은 두 모델이 같다.

사용법: CM1 원본 폴더를 tmp/cm1/cm1r22.0-const로 복사한 뒤 python verify/cm1_constfix.py tmp/cm1/cm1r22.0-const/src/constants.F, 다시 빌드.
태풍용은 tmp/cm1/cm1r22.0-const-rhofix에 이 스크립트와 verify/cm1_pblfix.py를 모두 적용한다.
"""
import sys

p = sys.argv[1]; s = open(p).read()
h = "        !  cm1 defaults:\n        g      = 9.81\n"  # testcase 5의 블록에도 287.0, 1004.0이 있으므로 기본값 블록의 머리말로 찾는다
a = h + "        rd     = 287.04\n        cp     = 1005.7\n"
b = h + "        rd     = 287.0\n        cp     = 1004.0\n"
assert s.count(a) == 1 and s.count(b) == 0, "CM1 r22.0의 원본 constants.F가 아니거나 이미 고쳤다"
open(p, "w").write(s.replace(a, b))
