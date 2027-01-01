import Link from "next/link";
import { GENERAL_AFFILIATE_NOTICE } from "@/lib/affiliate";

const SERVICE_LINKS = [
  { href: "/", label: "핫딜" },
  { href: "/?category=flight", label: "여행 특가" },
  { href: "/price", label: "가격 기록 상품 전체" },
  { href: "/guides", label: "가격 비교 가이드" },
  { href: "/insights", label: "실제 가격 추적 사례" },
  { href: "/about", label: "사이트 소개" },
];

function BrandMark() {
  return (
    <svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="13" fill="#ef4444" />
      <path d="M24 12 V27" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" />
      <path
        d="M17 22 L24 29 L31 22"
        stroke="#fff"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <line x1="16" y1="35" x2="32" y2="35" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" />
    </svg>
  );
}

export default function AffiliateDisclosure() {
  return (
    <footer className="mt-14 bg-gray-950 text-gray-300">
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="grid gap-9 sm:grid-cols-2">
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5 text-white">
              <BrandMark />
              <span className="text-lg font-extrabold tracking-tight">떨어졌다</span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-6 text-gray-400">
              상품별 가격 이력과 추적 기간으로 평소보다 싼지 확인하세요. 신규 할인은 별도로 안내합니다.
            </p>
            <p className="mt-3 text-sm text-gray-400">
              문의:{" "}
              <a href="mailto:aimarket7329@gmail.com" className="text-gray-300 hover:text-white">
                aimarket7329@gmail.com
              </a>
            </p>
          </div>

          <nav aria-label="떨어졌다 서비스">
            <h2 className="text-sm font-bold text-white">서비스</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              {SERVICE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="text-gray-400 transition-colors hover:text-white">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

        </div>

        <div className="mt-9 border-t border-gray-800 pt-6 text-sm leading-relaxed text-gray-300">
          <p className="text-sm font-bold text-gray-200">제휴 링크 안내</p>
          <p className="mt-1">Dropped는 쿠팡 파트너스, 알리익스프레스 어필리에이트, 링크프라이스 제휴 프로그램에 참여합니다. 각 페이지에는 실제로 실린 링크에 맞는 고지를 링크 가까이에 표시합니다. 
            {GENERAL_AFFILIATE_NOTICE} 가격·할인 정보는 수집 시점 기준이며, 구매 전 판매 페이지에서 최종 가격을 확인해 주세요.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} 떨어졌다</p>
            <nav aria-label="정책 및 정보" className="flex flex-wrap gap-x-4 gap-y-2">
              <Link href="/privacy" className="transition-colors hover:text-gray-300">개인정보처리방침</Link>
              <Link href="/terms" className="transition-colors hover:text-gray-300">이용안내·면책</Link>
              <Link href="/about" className="transition-colors hover:text-gray-300">사이트 소개</Link>
              <Link href="/contact" className="transition-colors hover:text-gray-300">문의하기</Link>
              <a href="/feed.xml" className="transition-colors hover:text-gray-300">RSS</a>
            </nav>
          </div>
        </div>
      </div>
    </footer>
  );
}
