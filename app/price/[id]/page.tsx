import { withOg } from "@/lib/seo";
import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { getProductReport } from "@/lib/products";
import { getRelatedDeals } from "@/lib/deals";
import { formatWon, observedAtLabel } from "@/lib/format";
import TimeAgo from "@/components/TimeAgo";
import StalePriceNotice from "@/components/StalePriceNotice";
import { averageDiscount, priceStats, buyVerdict, isFreshPriceObservation, stalePriceVerdict, dailyPricePoints, isPricePageIndexable } from "@/lib/priceReport";
import { PLATFORM_LABEL, Platform } from "@/lib/types";
import { dropScore } from "@/lib/dropMetrics";
import PriceChart from "@/components/PriceChart";
import PriceReport from "@/components/PriceReport";
import PriceWatch from "@/components/PriceWatch";
import LikeButton from "@/components/LikeButton";
import BuyButton from "@/components/BuyButton";
import ShareButton from "@/components/ShareButton";
import SafeImage from "@/components/SafeImage";
import DealCard from "@/components/DealCard";
import Breadcrumb from "@/components/Breadcrumb";
import { ShippingBadge } from "@/components/DiscountBadge";
import { SITE_URL as SITE } from "@/lib/site";
import { productDisplayTitle, leadWithProductName } from "@/lib/productTitle";
import { purchaseSummary } from "@/lib/purchaseSummary";
import CoupangPartnersNotice from "@/components/CoupangPartnersNotice";
import { affiliatePrograms } from "@/lib/affiliate";
import { analyzePriceHistory } from "@/lib/priceAnalysis";
import { getSnapshotIndex, isKnownProduct, formatSnapshotTime } from "@/lib/priceSnapshot";
import PriceUnavailable from "@/components/PriceUnavailable";

export const revalidate = 300;

function mall(r: { mallName: string | null; platform: string }): string {
  return r.mallName || PLATFORM_LABEL[r.platform as Platform] || r.platform;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const id = Number((await params).id);
  const r = await getProductReport(id).catch(() => undefined);
  if (r === undefined) {
    // 응답은 503(Retry-After)이므로 색인을 막지 않고 주소만 고정한다.
    const known = isKnownProduct(await getSnapshotIndex(), id);
    return known
      ? withOg({ title: `상품 #${id} 가격 기록 (갱신 지연)`, description: "가격 기록 갱신이 잠시 지연되고 있습니다.", alternates: { canonical: `${SITE}/price/${id}` } })
      : withOg({ title: "상품을 찾을 수 없음", robots: { index: false, follow: false } });
  }
  if (!r) return withOg({ title: "상품을 찾을 수 없음", robots: { index: false, follow: false } });
  const canonical = `${SITE}/price/${r.id}`;
  const stats = r.currentPrice == null ? null : priceStats(r.history, r.currentPrice);
  const indexable = isPricePageIndexable(stats?.enoughData ?? false, r.lastCheckedAt);
  const period = stats ? `추적 ${stats.trackedDays}일 · ${stats.points}회 가격 확인 · 서로 다른 날짜 ${stats.observedDays}일` : "가격 이력 수집 중";
  const displayTitle = productDisplayTitle(leadWithProductName(r.title));
  return withOg({
    title: stats?.enoughData ? `${displayTitle} 가격 추이` : `${displayTitle} 마지막 확인 가격`,
    description: r.currentPrice == null
      ? `${r.categoryName} · 가격 이력 수집을 준비하고 있습니다.`
      : `${r.categoryName} · 마지막 확인 가격 ${formatWon(r.currentPrice)} · ${period}. 가격 변동과 수집 시점을 확인하세요.`,
    robots: { index: indexable, follow: true },
    alternates: { canonical },
    openGraph: {
      title: stats?.enoughData ? `${displayTitle} 가격 추이` : `${displayTitle} 마지막 확인 가격`,
      url: canonical,
      images: r.imageUrl ? [r.imageUrl] : [],
    },
  });
}

export default async function ProductPricePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = Number((await params).id);
  let r: Awaited<ReturnType<typeof getProductReport>>;
  try {
    r = await getProductReport(id);
  } catch (error) {
    console.error("price page unavailable", id, error);
    // 과거에 공개한 상품이면 503(엣지가 상태를 바꿈), 처음 보는 번호면 404.
    if (isKnownProduct(await getSnapshotIndex(), id)) return <PriceUnavailable id={id} />;
    notFound();
  }
  if (!r) notFound();

  const relatedDeals = await getRelatedDeals(r.categorySlug, r.id, 6, r.title).catch(() => []);

  const currentPrice = r.currentPrice;
  const stats = currentPrice == null ? null : priceStats(r.history, currentPrice);
  const realRate = stats ? averageDiscount(stats) : 0;
  const freshObservation = isFreshPriceObservation(r.lastCheckedAt);
  const verdict = stats
    ? freshObservation ? buyVerdict(realRate, stats.isLowest, stats.lowestLabel, stats.enoughData) : stalePriceVerdict()
    : null;
  const score =
    stats && verdict && currentPrice != null && freshObservation
      ? dropScore({
          platform: r.platform as Platform,
          categorySlug: r.categorySlug,
          discountVsAvg: realRate > 0 ? realRate : null,
          discountVsList: 0,
          isLowestEver: stats.isLowest,
          likeCount: r.likeCount,
          clickCount: 0,
          baselinePrice: stats.avg30 ?? 0,
          currentPrice,
          trackedDays: stats.trackedDays,
          checkedAt: r.lastCheckedAt ?? null,
          avg30Price: stats.avg30 ?? null,
          avg90Price: stats.avg90 ?? null,
        })
      : null;
  const scoreTone = score?.tone ?? (score ? null : verdict ? null : "weak");
  const scoreClass =
    scoreTone === "hot"
      ? "border-green-200 bg-green-100 text-green-800"
      : scoreTone === "good"
      ? "border-emerald-200 bg-emerald-100 text-emerald-800"
      : scoreTone === "ok"
      ? "border-yellow-200 bg-yellow-100 text-yellow-800"
      : scoreTone === "weak"
      ? "border-blue-200 bg-blue-100 text-blue-700"
      : "border-gray-200 bg-gray-100 text-gray-600";
  const scoreLabel = score?.label ?? verdict?.title;
  const scoreEmoji =
    scoreTone === "hot" || scoreTone === "good"
      ? "🟢"
      : scoreTone === "ok"
      ? "🟡"
      : scoreTone === "weak"
      ? "🔵"
      : "🟠";

  const checkedDay = r.lastCheckedAt ? new Date(Date.parse(r.lastCheckedAt) + 9 * 3600000).toISOString().slice(0, 10) : null;
  // 가격과 확인일을 함께 밝힌다. 판매 페이지 링크(제휴)가 아니라 이 기록 페이지를 Offer 주소로 쓴다.
  const jsonLd = currentPrice != null && checkedDay ? {
    "@context": "https://schema.org",
    "@type": "Product",
    name: r.title,
    image: r.imageUrl ? [r.imageUrl] : undefined,
    category: r.categoryName,
    description: `${mall(r)} 판매 가격 기록. ${checkedDay} 확인 가격 ${formatWon(currentPrice)}${stats ? `, 추적 ${stats.trackedDays}일·관측 ${stats.points}회` : ""}.`,
    offers: {
      "@type": "Offer",
      price: currentPrice,
      priceCurrency: "KRW",
      url: `${SITE}/price/${r.id}`,
      validFrom: r.lastCheckedAt,
      description: `${checkedDay} 확인 가격 (Dropped 자동 수집, 실시간 판매가 아님)`,
      seller: { "@type": "Organization", name: mall(r) },
    },
  } : null;
  const analysis = stats && currentPrice != null ? analyzePriceHistory(r.history, stats) : null;
  const dailyHistory = dailyPricePoints(r.history);
  const recentObservedDays = dailyHistory.slice(-7).reverse();
  const buyPrograms = affiliatePrograms([{ url: r.affiliateUrl, platform: r.platform }]);
  const relatedPrograms = affiliatePrograms(relatedDeals.map((d) => ({ url: d.affiliateUrl, platform: d.platform })))
    .filter((p) => !buyPrograms.includes(p));

  const categoryHref = `/category/${r.categorySlug}`;
  const headingTitle = leadWithProductName(r.title);
  const summary = stats && currentPrice != null
    ? purchaseSummary({ current: currentPrice, stats, platform: r.platform, shippingFee: r.shippingFee, lastCheckedAt: r.lastCheckedAt, fresh: freshObservation })
    : null;
  const observed = observedAtLabel(r.lastCheckedAt);

  return (
    <div>
      {jsonLd && <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c").replace(/>/g, "\\u003e"),
        }}
      />}

      <Breadcrumb
        items={[
          { label: "홈", href: "/" },
          { label: "가격 기록 상품", href: "/price" },
          { label: r.categoryName, href: categoryHref },
          { label: productDisplayTitle(headingTitle, 40) },
        ]}
      />

      <div className="grid gap-6 md:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <SafeImage
            src={r.imageUrl}
            alt={`${r.title} 상품 이미지`}
            className="aspect-square w-full object-cover"
          />
        </div>

        <div className="flex flex-col">
          <div className="mb-2 flex items-center gap-1.5 text-sm text-gray-600">
            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-600">
              {mall(r)}
            </span>
            <Link href={categoryHref} className="hover:text-gray-600">
              {r.categoryName}
            </Link>
          </div>

          <h1 className="line-clamp-2 break-words text-lg font-bold leading-snug" title={r.title}>{headingTitle}</h1>
          {headingTitle !== r.title.replace(/\s+/g, " ").trim() || r.title.length > 60 ? (
            <details className="mt-1 text-sm text-gray-600">
              <summary className="cursor-pointer font-semibold">판매처 원래 상품명 보기</summary>
              <p className="mt-1 break-words">{r.title}</p>
            </details>
          ) : null}
          {currentPrice == null ? (
            <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-900">
              요즘 뜨는 상품으로 새로 등록됐습니다. 가격 이력 수집을 준비하고 있습니다.
            </div>
          ) : (
            <StalePriceNotice lastCheckedAt={r.lastCheckedAt} initialStale={!freshObservation}>
              {!r.hasActiveDeal && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
                  지금은 특가 목록에 올라 있지 않은 상품입니다. 아래는 마지막으로 확인한 가격이며, 비슷한 상품의 현재 특가도 함께 비교해 보세요.
                </div>
              )}
            </StalePriceNotice>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {stats?.enoughData && (score || verdict) && (
              <span
                className={`inline-flex items-center gap-1 rounded-full text-sm font-extrabold ${scoreClass}`}
              >
                {scoreEmoji} {scoreLabel}
              </span>
            )}
            <ShippingBadge fee={r.shippingFee} />
          </div>
          {stats?.enoughData && stats.avg30 != null && currentPrice != null && (
            <p className="mt-2 text-sm text-gray-600">
              최근 30일 관측 평균 {formatWon(stats.avg30)} 대비 {realRate > 0 ? `${realRate}% 낮음` : stats.avg30 > currentPrice ? `낮지만 90일 평균 ${formatWon(stats.avg90 ?? stats.avg30)}보다는 싸지 않음` : "하락 아님"} · 가격 점수는 이전 최저가와 추적 기간도 함께 반영합니다.
            </p>
          )}

          <div className="mt-4 rounded-xl bg-gray-50 p-4">
            {currentPrice != null && r.listPrice > 0 && r.listPrice > currentPrice && (
              <div className="text-sm text-gray-600 line-through">
                정가 {formatWon(r.listPrice)}
              </div>
            )}
            {currentPrice == null ? (
              <div className="mt-1 text-lg font-extrabold text-gray-600">가격 수집 준비 중</div>
            ) : (
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-3xl font-extrabold text-brand">{formatWon(currentPrice)}</span>
                {observed && <span className="text-sm font-semibold text-gray-600">{observed}</span>}
                {r.snapshotAt && <span className="block text-sm text-gray-600">기준 시각 {formatSnapshotTime(r.snapshotAt)}에 확인한 가격 기록입니다.</span>}
              </div>
            )}
            {currentPrice != null && (
              <p className="mt-1 text-sm text-gray-600">마지막 수집 시점의 가격 · 실시간 판매가가 아닙니다</p>
            )}
            {r.unitPrice && (
              <div className="mt-0.5 text-sm text-gray-600">{r.unitPrice}</div>
            )}
            {r.lastCheckedAt && (
              <div className="mt-2 text-sm text-gray-600" suppressHydrationWarning>
                마지막 자동 관측: <TimeAgo iso={r.lastCheckedAt} />
              </div>
            )}
          </div>

          {stats && (
            <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="text-sm font-extrabold text-gray-900">이 상품의 가격 이력</h2>
              {stats.enoughData ? <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                <div><dt className="text-gray-600">관측 범위</dt><dd className="font-bold">추적 {stats.trackedDays}일 · {stats.points}회 · 관측일 {stats.observedDays}일</dd></div>
                <div><dt className="text-gray-600">{stats.trackedDays >= 30 ? "30일 평균" : `추적 ${stats.trackedDays}일 평균`}</dt><dd className="font-bold">{stats.avg30 != null ? formatWon(stats.avg30) : "자료 없음"}</dd></div>
                <div><dt className="text-gray-600">{stats.lowestLabel}</dt><dd className="font-bold">{formatWon(stats.trackedDays >= 90 ? stats.min90 ?? stats.minAll : stats.minAll)}</dd></div>
                <div><dt className="text-gray-600">가격 위치</dt><dd className="font-bold">더 낮았던 기록 {stats.percentile}%</dd></div>
              </dl> : <p className="mt-2 text-sm text-gray-600">추적 {stats.trackedDays}일 · 가격 확인 {stats.points}회 중 서로 다른 관측일은 {stats.observedDays}일입니다. 가격 판정에는 최소 14일의 추적 기간과 서로 다른 관측일 14일이 모두 필요합니다.</p>}
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            <LikeButton productId={r.id} initialCount={r.likeCount} />
            <ShareButton path={`/price/${r.id}`} title={r.title} compact />
            <div className="flex-1">
              <BuyButton productId={r.id} href={r.affiliateUrl}>
                {r.platform === "coupang" ? "쿠팡에서 보기 →" : "판매 페이지로 →"}
              </BuyButton>
            </div>
          </div>
          <CoupangPartnersNotice className="mt-2" programs={buyPrograms} />
          <p className="mt-2 text-center text-sm text-gray-600">
            {buyPrograms.length ? "제휴 링크입니다. " : ""}표시 가격은 선택 옵션·배송지·배송비·쿠폰 적용에 따라 최종 결제금액과 다를 수 있습니다. 구매 전에 판매 페이지에서 옵션과 총액을 확인하세요.
          </p>
          <PriceWatch productId={r.id} currentPrice={currentPrice}
            lowestPrice={stats?.min90 ?? stats?.minAll ?? null} checkedAt={r.lastCheckedAt} trackedDays={stats?.trackedDays ?? null} />
        </div>
      </div>

      {summary && (
        <section aria-labelledby="purchase-summary" className="mt-8 rounded-xl border border-gray-200 bg-white p-5">
          <h2 id="purchase-summary" className="text-base font-bold text-gray-900">구매 판단 요약</h2>
          <p className="mt-2 text-base font-semibold leading-7 text-gray-900">{summary.headline}</p>
          {summary.paragraphs.map((text) => (
            <p key={text} className="mt-2 text-[15px] leading-7 text-gray-700">{text}</p>
          ))}
          <h3 className="mt-4 text-sm font-bold text-gray-900">사기 전에 확인할 것</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-gray-700">
            {summary.checklist.map((item) => <li key={item}>{item}</li>)}
          </ul>
          {r.platform === "aliexpress" && (
            <p className="mt-2 text-sm text-gray-600">
              통관·관부가세 기준은 <a href="https://unipass.customs.go.kr" target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline">관세청 유니패스</a>에서 확인할 수 있습니다.
            </p>
          )}
          <p className="mt-3 text-sm text-gray-600">
            확인 시각: {summary.checkedLabel ?? "기록 없음"} · 이 요약은 Dropped가 수집한 가격 기록으로 자동 계산했으며, 판매 페이지의 현재 가격과 다를 수 있습니다.
          </p>
        </section>
      )}

      {analysis && (
        <section aria-labelledby="price-analysis" className="mt-8 rounded-xl border border-gray-200 bg-white p-5">
          <h2 id="price-analysis" className="text-base font-bold text-gray-900">이 가격 기록이 말해 주는 것</h2>
          {analysis.paragraphs.map((text) => <p key={text} className="mt-2 text-[15px] leading-7 text-gray-700">{text}</p>)}
          <h3 className="mt-4 text-sm font-bold text-gray-900">언제 사면 좋을까</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-gray-700">
            {analysis.whenToBuy.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <p className="mt-3 text-sm text-gray-600">해석 기준은 <Link href="/guides/true-lowest-price" className="font-semibold text-brand underline">최저가 읽는 법</Link>과 <Link href="/guides/price-drop-failures" className="font-semibold text-brand underline">가격 판단 실패 사례</Link>에 정리했습니다.</p>
        </section>
      )}

      {stats?.enoughData && verdict && (
        <section className="mt-8">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">🧾 가격 리포트 — 지금 살까?</h2>
            <Link href="/guides/true-lowest-price" className="text-sm font-medium text-brand-dark hover:underline">최저가 읽는 법 →</Link>
          </div>
          <PriceReport
            stats={stats}
            verdict={verdict}
            listPrice={r.listPrice}
            dropScore={score ?? undefined}
            lastCheckedAt={r.lastCheckedAt}
          />
        </section>
      )}

      {r.history.length >= 3 && (stats?.trackedDays ?? 0) >= 2 && <section className="mt-8">
        <h2 className="mb-2 text-base font-bold">📉 가격 변동 그래프</h2>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          {/* 하루 대표가격만 넘겨 페이지에 실리는 데이터를 줄인다(차트도 같은 기준으로 계산). */}
          <PriceChart history={dailyHistory} referenceTime={Date.now()} />
          {recentObservedDays.length > 1 && <details className="mt-4 rounded-lg border border-gray-200 p-4">
            <summary className="cursor-pointer font-bold">최근 관측일별 가격을 표로 보기</summary>
            <p className="mt-2 text-sm text-gray-700">한국시간 기준 최근 관측일을 최대 7일 표시합니다. 같은 날 여러 번 관측했다면 저장된 기록의 중앙값을 사용합니다. 관측이 없는 날은 표에도 없습니다.</p>
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">최근 관측일과 날짜별 대표 가격</caption>
              <thead><tr className="border-b"><th scope="col" className="py-2">관측일</th><th scope="col" className="py-2">대표 가격</th></tr></thead>
              <tbody>{recentObservedDays.map(point => <tr key={point.collectedAt} className="border-b border-gray-100">
                <th scope="row" className="py-2 font-normal">{new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium' }).format(new Date(point.collectedAt))}</th>
                <td className="py-2">{formatWon(point.price)}</td>
              </tr>)}</tbody>
            </table>
          </details>}
        </div>
      </section>}

      {relatedDeals.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">📦 비슷한 상품 특가</h2>
            <Link
              href={categoryHref}
              className="text-sm text-gray-600 hover:text-gray-800"
            >
              더보기 →
            </Link>
          </div>
          <CoupangPartnersNotice className="mb-3" programs={relatedPrograms} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {relatedDeals.map((deal) => (
              <DealCard key={deal.id} deal={deal} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
