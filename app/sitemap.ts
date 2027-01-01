import { BASKET_IDS } from "@/lib/basketPrices";
import { loadSaleDeals } from "@/lib/seasonal-sale";
import { getSnapshotIndex } from "@/lib/priceSnapshot";
import type { MetadataRoute } from "next";
import { getRetailCatalog } from '@/lib/retailCatalog';
import { isDiscoverableRetailOffer } from '@/lib/retail';
import { getDeals } from "@/lib/deals";
import { SITE_URL } from "@/lib/site";
import { CATEGORIES } from "@/lib/types";
import { headlineDropRate, isVerifiedBestDeal } from "@/lib/dropMetrics";
import { GUIDES } from "@/lib/guides";
import { getPriceInsights } from "@/lib/insights";
import { priceStats, isPricePageIndexable } from "@/lib/priceReport";
import { readPriceHistory } from "@/lib/priceHistory";
import { supabase } from "@/lib/supabase";
import { GUIDE_UPDATED } from "@/lib/guideMeta";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A failed upstream price-history request must never turn the whole sitemap
  // into a 500. Stable editorial URLs remain discoverable while data recovers.
  const deals = await getDeals().catch((error) => {
    console.error("sitemap deals unavailable:", error);
    return [];
  });
  const insights = await getPriceInsights().catch((error) => {
    console.error("sitemap insights unavailable:", error);
    return [];
  });
  const verified = deals.filter(isVerifiedBestDeal);
  const sale = await loadSaleDeals();
  const saleIndexable = sale.elevenst.length + sale.ali.length >= 6;
  const categoryCounts = new Map<string, number>();
  for (const deal of verified) categoryCounts.set(deal.categorySlug, (categoryCounts.get(deal.categorySlug) ?? 0) + 1);
  const hasDomestic = verified.some((d) => d.platform !== "aliexpress");
  const hasGlobal = verified.some((d) => d.platform === "aliexpress");
  const hasLowest = deals.some((d) => (d.isLowestEver || Boolean(d.min90Price && d.currentPrice <= d.min90Price)) && (d.trackedDays ?? 0) >= 14 && (d.historyPointCount ?? 0) >= 20);
  const hasDrop = deals.some((d) => headlineDropRate(d) >= 25 && (d.trackedDays ?? 0) >= 14 && (d.historyPointCount ?? 0) >= 20);

  const now = new Date().toISOString();
  const staticRoutes: MetadataRoute.Sitemap = ([
    { url: SITE_URL, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/store-deals`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE_URL}/store-deals/calendar`, changeFrequency: 'daily', priority: 0.7 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/contact`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/guides`, changeFrequency: "weekly", priority: 0.95 },
    { url: `${SITE_URL}/market-prices`, changeFrequency: "daily", priority: 0.95 },
    ...BASKET_IDS.map((id) => ({ url: `${SITE_URL}/market-prices/${id}`, changeFrequency: "daily" as const, priority: 0.8 })),
    { url: `${SITE_URL}/price`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/unit-price`, changeFrequency: "monthly", priority: 0.85 },
    ...(saleIndexable ? [{ url: `${SITE_URL}/events/1111`, changeFrequency: "monthly" as const, priority: 0.3 }] : []),
    ...GUIDES.map((guide) => ({ url: `${SITE_URL}/guides/${guide.slug}`, changeFrequency: "monthly" as const, priority: 0.9 })),
    ...(insights.length >= 3 ? [{ url: `${SITE_URL}/insights`, changeFrequency: "daily" as const, priority: 0.9 }] : []),
    ...(hasDomestic ? [{ url: `${SITE_URL}/deals/domestic`, changeFrequency: "hourly" as const, priority: 0.8 }] : []),
    ...(hasGlobal ? [{ url: `${SITE_URL}/deals/global`, changeFrequency: "hourly" as const, priority: 0.8 }] : []),
    ...(hasLowest ? [{ url: `${SITE_URL}/lowest-price`, changeFrequency: "hourly" as const, priority: 0.9 }] : []),
    ...(hasDrop ? [{ url: `${SITE_URL}/price-drop`, changeFrequency: "hourly" as const, priority: 0.9 }] : []),
    ...CATEGORIES.filter((c) => c.dealType === "shopping" && (categoryCounts.get(c.slug) ?? 0) >= 3).map((c) => ({
      url: `${SITE_URL}/category/${c.slug}`,
      changeFrequency: "hourly" as const,
      priority: 0.85,
    })),
  ] as MetadataRoute.Sitemap).map((route) => ({
    ...route,
    // Editorial pages change with their content date; data hubs change on every rebuild.
    lastModified: /\/(about|contact|privacy|terms|guides|unit-price|events)(\/|$)/.test(route.url.slice(SITE_URL.length)) ? GUIDE_UPDATED : now,
  }));

  // The home list removes similar deal cards. A product can still have a valid
  // price report even when its card was deduplicated, so use the raw active
  // product IDs before applying the same history test as /price/[id].
  const candidateIds = new Set(deals
    .filter((deal) => deal.status === "active" && !deal.isPriceError)
    .map((deal) => deal.productId));
  if (supabase) {
    try {
      for (let offset = 0; offset < 3000; offset += 1000) {
        const { data, error } = await supabase.from("v_active_deals")
          .select("product_id").eq("status", "active").range(offset, offset + 999);
        if (error) throw error;
        for (const row of data ?? []) candidateIds.add(Number(row.product_id));
        if (!data || data.length < 1000) break;
      }
    } catch (error) {
      console.error("sitemap active product IDs unavailable:", error);
    }
    try {
      // Popular-feed products keep useful price histories after their deal card
      // ends. Their canonical pages may still be indexable, so include them in
      // the same history check instead of limiting the sitemap to active deals.
      for (let offset = 0; offset < 3000; offset += 1000) {
        const { data, error } = await supabase.from("products")
          .select("id").eq("platform", "cps")
          .like("external_product_id", "pp_%").range(offset, offset + 999);
        if (error) throw error;
        for (const row of data ?? []) candidateIds.add(Number(row.id));
        if (!data || data.length < 1000) break;
      }
    } catch (error) {
      console.error("sitemap popular product IDs unavailable:", error);
    }
  }
  const candidates = [...candidateIds].filter((id) => Number.isSafeInteger(id) && id > 0);
  const indexableProducts = new Map<number, string>();
  const batches: number[][] = [];
  for (let offset = 0; offset < candidates.length; offset += 100) batches.push(candidates.slice(offset, offset + 100));
  let nextBatch = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (nextBatch < batches.length) {
    const batch = batches[nextBatch++];
    try {
      const histories = await readPriceHistory(batch, new Date(Date.now() - 90 * 86400000).toISOString());
      for (const [id, history] of histories) {
        const latest = history.at(-1);
        if (!latest) continue;
        const stats = priceStats(history, latest.price);
        if (isPricePageIndexable(stats?.enoughData ?? false, latest.collectedAt)) {
          indexableProducts.set(id, latest.collectedAt);
        }
      }
    } catch (error) {
      console.error("sitemap price histories unavailable:", error);
    }
  } }));
  const snapshot = await getSnapshotIndex();
  for (const [id, entry] of Object.entries(snapshot?.products ?? {})) {
    // Older snapshots retain at most two observations per Korean date.
    const observedDays = entry.observedDays ?? Math.ceil(entry.points / 2);
    const span = Date.parse(entry.lastCheckedAt ?? "") - Date.parse(entry.firstCheckedAt ?? "");
    if (entry.lastCheckedAt && isPricePageIndexable(observedDays >= 14 && span >= 14 * 86400000, entry.lastCheckedAt) && !indexableProducts.has(Number(id))) {
      indexableProducts.set(Number(id), entry.lastCheckedAt);
    }
  }
  const dealRoutes: MetadataRoute.Sitemap = [...indexableProducts]
    .map(([id, lastModified]) => ({
      url: `${SITE_URL}/price/${id}`,
      lastModified,
      changeFrequency: "daily" as const,
      // Product price pages are numerous template pages: keep them indexable but
      // well below guides and analysis hubs; prices not re-checked in 48 hours go lowest.
      priority: Date.now() - Date.parse(lastModified) <= 48 * 3600_000 ? 0.3 : 0.1,
    }));

  // Insight reports use the same product-history data as /price/[id]. Include
  // them when the deal view's history was too sparse to qualify above.
  const insightRoutes: MetadataRoute.Sitemap = insights
    .filter(({ product }) => !indexableProducts.has(product.id) &&
      isPricePageIndexable(product.currentPrice != null && Boolean(priceStats(product.history, product.currentPrice)?.enoughData), product.lastCheckedAt))
    .map(({ product }) => ({
      url: `${SITE_URL}/price/${product.id}`,
      lastModified: product.lastCheckedAt ?? undefined,
      changeFrequency: "daily" as const,
      // Insight products have long, fresh histories: still below editorial pages.
      priority: 0.35,
    }));

  const retailRoutes: MetadataRoute.Sitemap = await getRetailCatalog().then(({catalog}) =>
    [...new Map(catalog.offers.filter(o => isDiscoverableRetailOffer(o)).map(o => [o.id, o])).values()]
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).slice(0, 120)
      .map(o => ({url: `${SITE_URL}/store-deals/${encodeURIComponent(o.id)}`, lastModified: o.lastSeenAt, changeFrequency: 'daily' as const, priority: 0.3}))
  ).catch(() => []); // Keep existing discovery routes available if a feed fails.
  const ordered = [...staticRoutes].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  return [...ordered, ...insightRoutes, ...dealRoutes, ...retailRoutes];
}
