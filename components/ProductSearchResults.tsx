import Link from "next/link";
import { ProductSearchRow } from "@/lib/products";
import { PLATFORM_LABEL, Platform } from "@/lib/types";
import { formatWon, timeAgo } from "@/lib/format";
import SafeImage from "./SafeImage";

/**
 * 검색 결과 — '가격 추적 중인 상품' 카드. 지금 특가가 아니어도, 이력으로
 *   지금 살 만한지(🟢/🟡/🔴) 판정을 달아 상세 가격페이지로 보낸다.
 */
export default function ProductSearchResults({
  rows,
  query,
  catalog = false,
}: {
  rows: ProductSearchRow[];
  query: string;
  catalog?: boolean;
}) {
  if (!rows.length) return null;

  // 같은 판매처에서 같은 제목·가격으로 여러 번 수집된 행은 사용자가 서로
  // 다른 상품으로 오해하지 않도록 검색 화면에서 한 번만 보여준다.
  const uniqueRows = rows.filter((row, index, all) => {
    const key = `${row.title.replace(/\s+/g, "").toLowerCase()}|${row.mallName ?? row.platform}|${row.currentPrice}`;
    return all.findIndex((candidate) =>
      `${candidate.title.replace(/\s+/g, "").toLowerCase()}|${candidate.mallName ?? candidate.platform}|${candidate.currentPrice}` === key
    ) === index;
  });

  return (
    <section className="mb-8">
      {!catalog && <div className="mb-3">
        <h2 className="text-lg font-extrabold text-gray-900">
          가격을 기록 중인 “{query}” 상품 {uniqueRows.length}개
        </h2>
        <p className="mt-0.5 text-sm leading-5 text-gray-500">할인 여부와 관계없이 보여 줍니다. 상품을 누르면 가격 그래프와 지난 최저가를 볼 수 있습니다.</p>
      </div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {uniqueRows.map((r) => (
          <Link
            key={r.id}
            href={`/price/${r.id}`}
            className="group flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white transition hover:shadow-md"
          >
            <div className="relative aspect-[3/2] overflow-hidden bg-gray-100">
              <SafeImage
                src={r.imageUrl}
                alt={r.title}
                className="h-full w-full object-contain transition group-hover:scale-105"
              />
              <span
                className={`absolute left-2 top-2 rounded-full border px-2 py-0.5 text-[12px] font-extrabold shadow-sm ${r.verdictCls}`}
              >
                {r.verdictIcon} {r.verdictTitle}
              </span>
            </div>
            <div className="flex flex-1 flex-col gap-1 p-3">
              <span className="text-[12px] text-gray-600">
                {r.mallName ??
                  PLATFORM_LABEL[r.platform as Platform] ??
                  r.categoryName}
              </span>
              <h3 className="line-clamp-2 text-sm font-medium text-gray-800">
                {r.title}
              </h3>
              <div className="mt-auto space-y-1 border-t border-gray-100 pt-2 text-sm">
                <div className="whitespace-nowrap text-lg font-extrabold text-brand">{formatWon(r.currentPrice)}</div>
                <div className="text-sm text-gray-600" suppressHydrationWarning>{timeAgo(r.lastCheckedAt)} 확인{r.unitPrice && ` · ${r.unitPrice}`}</div>
                {r.averagePrice != null && <div className="flex flex-wrap justify-between gap-x-2 text-gray-600"><span>{r.averageLabel}</span><strong className="whitespace-nowrap text-gray-800">{formatWon(r.averagePrice)}</strong></div>}
                <div className="flex flex-wrap justify-between gap-x-2 text-gray-600"><span>{r.lowestLabel}</span><strong className="whitespace-nowrap text-gray-800">{formatWon(r.lowestPrice)}</strong></div>
                <div className="flex flex-wrap justify-between gap-x-2 pt-1 font-bold">
                  <span className={r.rate > 0 ? "text-blue-600" : "text-gray-500"}>{r.averagePrice && r.averagePrice > 0 ? `평균 대비 ${Math.abs((r.currentPrice - r.averagePrice) / r.averagePrice * 100).toFixed(1)}% ${r.currentPrice < r.averagePrice ? '낮음' : r.currentPrice > r.averagePrice ? '높음' : '차이'}` : '평균 비교 기록 부족'}</span>
                  <span className="whitespace-nowrap text-gray-700 group-hover:text-brand">가격 그래프 →</span>
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
