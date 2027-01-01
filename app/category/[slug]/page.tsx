import TimeAgo from "@/components/TimeAgo";
import { withOg } from "@/lib/seo";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCuratedDeals, getDeals, getLastPriceUpdate, SortKey, PriceStatusKey, PRICE_STATUS } from "@/lib/deals";
import { hotDealScore, isVerifiedBestDeal, limitHealthDeals } from "@/lib/dropMetrics";
import { categoryHref, PAGE_SIZE } from "@/lib/nav";
import { CATEGORIES } from "@/lib/types";
import { SITE_URL } from "@/lib/site";
import DealGrid from "@/components/DealGrid";
import ProductSearchResults from "@/components/ProductSearchResults";
import { getCategoryProducts } from "@/lib/products";
import SortDropdown from "@/components/SortDropdown";
import Pagination from "@/components/Pagination";
import TopDrops from "@/components/TopDrops";
import Breadcrumb from "@/components/Breadcrumb";

export const revalidate = 300;

const SHOPPING_CATS = CATEGORIES.filter((c) => c.dealType === "shopping");

export function generateStaticParams() {
  return SHOPPING_CATS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const [routeParams, query] = await Promise.all([params, searchParams]);
  const cat = SHOPPING_CATS.find((c) => c.slug === routeParams.slug);
  if (!cat) return withOg({ title: "카테고리 없음", robots: { index: false, follow: false } });
  // Use the same site-wide deduplicated set as sitemap.ts. A category-only
  // query can include cards omitted from the global sitemap and accidentally
  // mark a page indexable while its URL is absent there.
  const deals = await getDeals();
  const indexableCount = deals.filter((deal) => deal.categorySlug === cat.slug && isVerifiedBestDeal(deal)).length;
  return withOg({
    title: `${cat.name} 가격 이력·특가`,
    description: `${cat.name} 상품의 현재 가격, 실제 추적 기간, 평균 대비 변화를 확인하세요. 이력이 부족한 상품은 별도로 안내합니다.`,
    robots: { index: indexableCount >= 3 && Object.keys(query).length === 0, follow: true },
    alternates: { canonical: `${SITE_URL}/category/${cat.slug}` },
  });
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sort?: string; ps?: string; scope?: string; page?: string }>;
}) {
  const [routeParams, query] = await Promise.all([params, searchParams]);
  const cat = SHOPPING_CATS.find((c) => c.slug === routeParams.slug);
  if (!cat) notFound();

  const validSorts: SortKey[] = ["discount", "popular", "discount_asc", "price_asc", "price_desc", "recent"];
  const sort: SortKey = validSorts.includes(query.sort as SortKey)
    ? (query.sort as SortKey)
    : "discount";
  const validPs = new Set<PriceStatusKey>(["plunge", "lowest", "bigdrop", "fresh"]);
  const ps = validPs.has(query.ps as PriceStatusKey)
    ? (query.ps as PriceStatusKey)
    : undefined;
  const scope =
    query.scope === "domestic" || query.scope === "overseas"
      ? query.scope
      : undefined;
  const page = Math.max(1, parseInt(query.page ?? "1", 10) || 1);

  const basePath = `/category/${cat.slug}`;

  const [dropDeals, curated, lastUpdate, tracked] = await Promise.all([
    getDeals({ category: cat.slug, sort, priceStatus: ps, scope }),
    // 판매처 표시 할인은 카드에 기준을 적어 함께 보여 준다(가격 상태로 거를 때와 해외만 볼 때는 제외).
    !ps && scope !== "overseas" ? getCuratedDeals(sort, cat.slug) : Promise.resolve([]),
    getLastPriceUpdate(),
    !ps && page === 1 ? getCategoryProducts(cat.slug).catch(() => []) : Promise.resolve([]),
  ]);
  const dropIds = new Set(dropDeals.map((deal) => deal.productId));
  const fetched = [...dropDeals, ...curated.filter((deal) => !dropIds.has(deal.productId))];
  const shownIds = new Set(fetched.map((deal) => deal.productId));
  const trackedRows = tracked.filter((row) => !shownIds.has(row.id)
    && (scope !== "domestic" || row.platform !== "aliexpress") && (scope !== "overseas" || row.platform === "aliexpress"));

  const totalPages = Math.max(1, Math.ceil(fetched.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const deals = fetched.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const topDeals = !ps
    ? limitHealthDeals(
        fetched.filter(isVerifiedBestDeal).sort((a, b) => hotDealScore(b) - hotDealScore(a)),
        1
      ).slice(0, 6)
    : [];

  const sortParams: Record<string, string> = {};
  if (sort !== "discount") sortParams.sort = sort;
  if (ps) sortParams.ps = ps;
  if (scope) sortParams.scope = scope;

  const hrefFor = (next: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    const merged = { ...sortParams, ...next };
    Object.entries(merged).forEach(([key, value]) => {
      if (value) sp.set(key, value);
    });
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const paginationHref = (p: number) =>
    categoryHref(cat.slug, { sort, ps, scope, page: p });

  const psLabel = ps ? PRICE_STATUS.find((s) => s.key === ps)?.label : undefined;

  const sortOptions = [
    { key: "discount", label: "할인율" },
    { key: "popular", label: "인기" },
    { key: "recent", label: "최신" },
    { key: "price_asc", label: "낮은 가격" },
  ];
  const reasonOptions = [
    { key: "", label: "전체" },
    { key: "plunge", label: "급락" },
    { key: "lowest", label: "최저가" },
  ];
  const scopeTabs = [
    { key: "", label: "전체" },
    { key: "domestic", label: "국내딜" },
    { key: "overseas", label: "해외딜" },
  ];

  return (
    <div>
      <Breadcrumb
        items={[
          { label: "홈", href: "/" },
          { label: cat.name },
        ]}
      />

      {topDeals.length >= 3 && <TopDrops deals={topDeals} />}

      <div className="mb-4 flex flex-wrap gap-2">
        {scopeTabs.map((tab) => (
          <Link
            key={tab.key}
            href={hrefFor({ scope: tab.key || undefined })}
            className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition ${
              (scope ?? "") === tab.key
                ? "bg-brand text-white"
                : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {reasonOptions.map((option) => (
            <Link
              key={option.key}
              href={hrefFor({ ps: option.key || undefined, page: undefined })}
              className={`rounded-md px-2.5 py-1.5 text-sm font-bold transition ${
                (ps ?? "") === option.key
                  ? "bg-gray-900 text-white"
                  : "border border-gray-200 bg-white text-gray-500 hover:bg-gray-50"
              }`}
            >
              {option.label}
            </Link>
          ))}
        </div>
        <SortDropdown
          options={sortOptions}
          value={sort}
          param="sort"
          params={sortParams}
          basePath={basePath}
        />
      </div>

      <div className="mb-1 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="flex items-baseline text-xl font-extrabold">
          <span>{psLabel ?? cat.name}</span>
          <span className="ml-2 text-sm font-normal text-gray-600">
            {fetched.length}개
          </span>
        </h1>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-gray-600">
        <p>수집한 가격 이력과 현재 가격을 함께 확인하세요</p>
        {lastUpdate && (
          <p className="flex items-center gap-1.5 whitespace-nowrap" suppressHydrationWarning>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            가격 확인 <TimeAgo iso={lastUpdate} />
          </p>
        )}
      </div>

      {deals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-6 text-center text-gray-700">
          지금 이 카테고리에는 할인으로 확인된 상품이 없습니다.{trackedRows.length > 0 && " 아래에서 가격을 기록 중인 상품을 볼 수 있습니다."}
        </div>
      ) : (
        <>
          <DealGrid deals={deals} />
          <Pagination
            page={safePage}
            totalPages={totalPages}
            base={{}}
            hrefFn={paginationHref}
          />
        </>
      )}

      {trackedRows.length > 0 && (
        <section aria-labelledby="tracked-heading" className="mt-8">
          <h2 id="tracked-heading" className="text-lg font-extrabold text-gray-950">가격을 기록 중인 {cat.name} 상품</h2>
          <p className="mb-3 mt-1 text-sm leading-6 text-gray-700">평소보다 낮은 상품부터 보여 줍니다. 상품을 누르면 가격 그래프와 지난 최저가를 볼 수 있습니다.</p>
          <ProductSearchResults rows={trackedRows} query="" catalog />
        </section>
      )}
    </div>
  );
}
