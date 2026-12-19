"""CM1 r22.0의 ipbl=2 연직 혼합 경향을 단위 질량당 값으로 고친다 (명세 10 'CM1의 경계층 혼합').

원본에서 turbsz, turbuz, turbvz는 ρ·dφ/dt를 돌려주는데, ipbl=2 경로는 이를 thpten, qvpten, upten, vpten에 그대로 넣고
solve1.F가 단위 질량당 경향으로 더한다 (ipbl=0 경로는 rr = 1/ρ을 곱한다). 그래서 지면 근처의 마찰과 엔탈피 플럭스의 효과는
약 ρ배(1.15배) 크고, 상층의 혼합은 ρ배(고도 13 km에서 약 1/3) 작다. u는 u점 값인데 solve1.F가 다시 u점으로 평균하므로 셀 중심으로 옮긴다.

사용법: CM1 원본 폴더를 tmp/cm1/cm1r22.0-rhofix로 복사한 뒤 python verify/cm1_pblfix.py tmp/cm1/cm1r22.0-rhofix/src/turb.F, 다시 빌드
"""
import sys

p = sys.argv[1]; s = open(p).read(); a = "      endif  dobr09\n"
assert s.count(a) == 1 and "thpten(i,j,k)*rr(i,j,k)" not in s, "CM1 r22.0의 원본 turb.F가 아니거나 이미 고쳤다"
fix = """
        ! turbsz, turbuz, turbvz return rho-weighted tendencies: convert to tendencies per unit mass.
        ! upten (u points) is moved to scalar points because solve1 averages it back to u points.
        do k=1,nk
        do j=1,nj
        do i=1,ni
          thpten(i,j,k) = thpten(i,j,k)*rr(i,j,k)
          if( imoist.eq.1 ) qvpten(i,j,k) = qvpten(i,j,k)*rr(i,j,k)
          if( imoist.eq.1 .and. nqc.ge.1 ) qcpten(i,j,k) = qcpten(i,j,k)*rr(i,j,k)
          if( imoist.eq.1 .and. nqi.ge.1 ) qipten(i,j,k) = qipten(i,j,k)*rr(i,j,k)
          upten(i,j,k) = 0.5*(upten(i,j,k)+upten(i+1,j,k))*rr(i,j,k)
          vpten(i,j,k) = vpten(i,j,k)*rr(i,j,k)
        enddo
        enddo
        enddo

"""
open(p, "w").write(s.replace(a, fix + a))
