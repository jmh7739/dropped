"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const SECTIONS = [
  { href: "/", label: "핫딜", key: "hotdeal" },
  { href: "/market-prices", label: "장바구니 물가", key: "grocery" },
  { href: "/tracking", label: "전체상품", key: "tracking" },
  { href: "/store-deals", label: "마트·편의점", key: "retail" },
  { href: "/?category=flight", label: "여행딜", key: "travel" },
] as const;

export default function SectionNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = pathname === "/" && searchParams.get("category") === "flight"
    ? "travel"
    : pathname === '/market-prices'
      ? 'grocery'
    : pathname.startsWith('/store-deals')
      ? 'retail'
    : pathname === "/tracking"
      ? "tracking"
    : pathname === "/"
      ? "hotdeal"
      : null;

  return (
    <nav className="flex shrink-0 items-center gap-1.5 whitespace-nowrap" aria-label="주요 섹션">
      {SECTIONS.map((section) => (
        <Link
          key={section.key}
          href={section.href}
          aria-current={active === section.key ? "page" : undefined}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 py-1.5 text-sm font-extrabold transition ${
            active === section.key
              ? "bg-brand text-white shadow-sm"
              : "border border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50"
          }`}
        >
          <span aria-hidden="true">{section.key === "hotdeal" ? "🔥 " : section.key === 'grocery' ? '🧺 ' : section.key === 'retail' ? '🛒 ' : section.key === "tracking" ? "📊 " : "✈️ "}</span>{section.label}
        </Link>
      ))}
    </nav>
  );
}
