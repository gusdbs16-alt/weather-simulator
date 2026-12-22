"""AIJ Case A (1:1:2 건물) 풍동 실험 자료에서 유입 분포와 z = 0.125b 수평면의 측정값을 뽑아 JSON으로 쓴다 (명세 22의 B7).
자료: 일본건축학회 풍환경 CFD 지침 누리집의 CaseA(1_1_2).xls (Meng & Hibi 1998, doi:10.5359/jawe.1998.76_55). 자료 파일과 이 JSON은 저장소에 넣지 않는다.
사용: python verify/aij_extract.py <CaseA(1_1_2).xls> <out.json>   (xlrd 필요)
출력: inflow { zb (z/b), U, su (m/s) }, points [[x/b, y/b, U, V (m/s)], …], uin (U(z = 0.125b), m/s)"""
import sys, json, xlrd

wb = xlrd.open_workbook(sys.argv[1])
num = lambda v: isinstance(v, float)
inflow = [r for r in (wb.sheet_by_name('Inflow').row_values(i) for i in range(wb.sheet_by_name('Inflow').nrows)) if num(r[1]) and num(r[2])]
hol = next(s for s in wb.sheets() if s.name.startswith('Results(Hol'))
pts = [r for r in (hol.row_values(i) for i in range(hol.nrows)) if num(r[0]) and num(r[1]) and num(r[4])]
if any(abs(r[3] - 0.125) > 1e-9 for r in pts):
    raise SystemExit('z = 0.125b가 아닌 점이 있다')
uin = next(r[2] for r in inflow if abs(r[1] - 0.125) < 1e-9)
out = {'inflow': {'zb': [r[1] for r in inflow], 'U': [r[2] for r in inflow], 'su': [r[3] for r in inflow]}, 'points': [[r[1], r[2], r[4], r[5]] for r in pts], 'uin': uin}
json.dump(out, open(sys.argv[2], 'w'))
print(len(inflow), '층,', len(pts), '점, U_in', uin)
