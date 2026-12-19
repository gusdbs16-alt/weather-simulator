"""잠재 강도 (명세 10 진단량): tcpyPI에 이 모델의 기본장 사운딩을 넣는다.
사용: python verify/typhoon_pi.py 입력.json  ({"sounding": [[p Pa, T K, q kg/kg], ...], "cases": [[sst °C, C_K/C_D], ...]})
"""
import json, sys
import numpy as np
from tcpyPI import pi

d = json.load(open(sys.argv[1]))
s = np.array(d['sounding'], float)
p, T, q = s[:, 0] / 100.0, s[:, 1] - 273.15, s[:, 2] * 1e3
out = []
for sst, ck in d['cases']:
    v = pi(sst, 1014.8, p, T, q, CKCD=ck, ascent_flag=1, diss_flag=0, V_reduc=1.0, ptop=50, miss_handle=1)
    out.append(float(v[0]))
import tcpyPI
print(json.dumps({'pi': out, 'version': getattr(tcpyPI, '__version__', '?')}))
