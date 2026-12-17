"""IBM Plex를 사이트에 쓸 글자만 남겨 줄인다 (web/fonts 생성용, 평소에는 돌릴 필요 없음).

사용: python scripts/subset_fonts.py <원본.woff2> <결과.woff2> <새 글꼴 이름> <굵기 이름> <kr|latin|greek>
OFL의 예약 이름(Plex) 조건 때문에 줄인 글꼴은 이름을 바꾼다. fonttools와 brotli가 필요하다.
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

src, out, fam, style, kind = sys.argv[1:6]
hangul = [bytes([a, b]).decode("euc-kr") for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF)]  # KS X 1001, 2350자
latin = [chr(c) for c in range(0x20, 0x17F)] + list("–—‘’“”…•−×÷±≤≥≠≈√∂∫∇°′″→←↑↓⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃")
greek = [chr(c) for c in range(0x370, 0x400)] + list("≈✓✗⁻∇")
text = {"kr": hangul + latin, "latin": latin, "greek": greek}[kind]

font = TTFont(src)
opt = subset.Options()
opt.layout_features = ["kern", "liga", "tnum", "ccmp", "locl", "mark"]
opt.hinting = False
opt.name_IDs = ["*"]
s = subset.Subsetter(opt)
s.populate(text="".join(text))
s.subset(font)
name = font["name"]
for r in list(name.names):
    if r.nameID in (1, 16):
        r.string = fam
    elif r.nameID == 4:
        r.string = f"{fam} {style}"
    elif r.nameID in (3, 6):
        r.string = f"{fam}-{style}".replace(" ", "")
    elif r.nameID in (7, 18, 21, 22, 25):
        name.names.remove(r)
font.flavor = "woff2"
font.save(out)
cmap = font.getBestCmap()
print(out, "글자", len(cmap), "원본에 없는 글자:", "".join(c for c in dict.fromkeys(text) if ord(c) not in cmap and c.isprintable())[:60])
