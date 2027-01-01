import { supabase } from "./supabase";
import { PricePoint } from "./types";
import { priceStats, buyVerdict, isFreshPriceObservation, stalePriceVerdict, VerdictTier } from "./priceReport";
import { readPriceHistory } from "./priceHistory";
import { getSnapshotIndex, getSnapshotProduct, toPricePoints } from "./priceSnapshot";
import { cache } from "react";
import { averagePeriodLabel, lowestPeriodLabel } from "./dropMetrics";
import { deriveUnitPrice } from "./unitPrice";

function canonicalMallName(mallName: string | null | undefined, platform: string): string | null {
  const raw = (mallName ?? "").trim();
  const key = raw.toLowerCase();
  if (key === "하이마트" || key === "롯데하이마트") return "롯데하이마트";
  if (key === "예스24" || key === "yes24") return "YES24";
  if (key === "aliexpress" || key === "알리익스프레스") return "AliExpress";
  if (key === "11st" || key === "11번가") return "11번가";
  return raw || (platform === "aliexpress" ? "AliExpress" : null);
}

export function usableProductTitle(title: string): boolean {
  const value = title.trim();
  return value.length >= 4 && !/^[A-Z]{2,}[A-Z0-9_-]*\d{3,}[A-Z0-9_-]*$/.test(value);
}

export function normalizeProductImage(url: string | null | undefined): string {
  const value = (url ?? "").trim();
  return value.startsWith("//") ? `https:${value}` : value;
}

export function productImageQuality(url: string): number {
  if (!/^https?:\/\//i.test(url)) return 0;
  if (/img\.linkprice\.com\/files\/glink\//i.test(url)) return 0;
  if (/(?:^|[_-])120(?:x|_)60(?:\.|[_-])/i.test(url)) return 0;
  return 2;
}

/**
 * SEO용 '상품 가격 페이지' 데이터 — 딜이 끝나도 유지되는 영구 리포트.
 *   products + price_history에서 직접 뽑아, 검색 유입용 canonical 페이지를 만든다.
 */
export interface ProductReport {
  id: number;
  platform: string;
  title: string;
  imageUrl: string;
  productUrl: string;
  affiliateUrl: string;
  listPrice: number;
  mallName: string | null;
  shippingFee: number | null;
  unitPrice: string | null;
  categorySlug: string;
  categoryName: string;
  currentPrice: number | null;
  history: PricePoint[];
  hasActiveDeal: boolean;
  likeCount: number;
  lastCheckedAt: string | null;
  /** DB를 읽지 못해 정적 사본으로 보여 줄 때 그 사본의 기준 시각. */
  snapshotAt: string | null;
}

export const getProductReport = cache(async function getProductReport(
  id: number
): Promise<ProductReport | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  // 정적 사본이 있으면 상품 정보·이력은 사본에서, 그 뒤의 새 가격만 DB에서 읽는다.
  const [snap, index] = await Promise.all([getSnapshotProduct(id), getSnapshotIndex()]);
  // A missing snapshot for a known product is already an observed data outage.
  // Re-querying that same product on every prerender/request amplifies the outage.
  // The scheduled incremental collector will fill the snapshot when data returns.
  if (!snap && index?.knownIds.includes(id)) {
    throw new Error('Known product price snapshot unavailable');
  }
  if (snap) {
    const read = await readPriceHistory([id]);
    const history = read.get(id) ?? toPricePoints(snap.history);
    const lastHistory = history[history.length - 1];
    return {
      id: snap.id, platform: snap.platform, title: snap.title, imageUrl: snap.imageUrl,
      productUrl: snap.productUrl, affiliateUrl: snap.affiliateUrl, listPrice: snap.listPrice,
      mallName: snap.mallName, shippingFee: snap.shippingFee,
      unitPrice: deriveUnitPrice(snap.title, Number(lastHistory?.price ?? snap.listPrice ?? 0), snap.unitPrice),
      categorySlug: snap.categorySlug, categoryName: snap.categoryName,
      currentPrice: lastHistory?.price ?? null, history,
      hasActiveDeal: snap.hasActiveDeal, likeCount: snap.likeCount,
      lastCheckedAt: lastHistory?.collectedAt ?? null,
      snapshotAt: read.snapshotOnly ? snap.feedAt ?? index?.generatedAt ?? null : null,
    };
  }
  if (!supabase) return null;

  const { data: p, error } = await supabase
    .from("products")
    .select("*, categories(slug, name)")
    .eq("id", id)
    .single();
  // "No row" means the product really does not exist (404). Any other database
  // failure must not be shown as a missing page.
  if (error && error.code !== "PGRST116") throw new Error(`Product report unavailable: ${error.code ?? error.message}`);
  if (error || !p) return null;

  const history = (await readPriceHistory([id])).get(id) ?? [];
  const { data: hd } = await supabase
    .from("hot_deals")
    .select("id")
    .eq("product_id", id)
    .eq("status", "active")
    .limit(1);

  const { data: stats } = await supabase
    .from("deal_stats")
    .select("like_count")
    .eq("product_id", id)
    .single();

  const lastHistory = history[history.length - 1];
  const cat = (p as any).categories;
  return {
    id: p.id,
    platform: p.platform,
    title: p.title,
    imageUrl: p.image_url ?? "",
    productUrl: p.product_url ?? "#",
    affiliateUrl: p.affiliate_url ?? p.product_url ?? "#",
    listPrice: p.list_price ?? 0,
    mallName: p.mall_name ?? null,
    shippingFee: p.shipping_fee ?? null,
    unitPrice: deriveUnitPrice(p.title ?? "", Number(lastHistory?.price ?? p.list_price ?? 0), p.unit_price),
    categorySlug: cat?.slug ?? "",
    categoryName: cat?.name ?? "기타",
    currentPrice: lastHistory?.price ?? null,
    history,
    hasActiveDeal: (hd?.length ?? 0) > 0,
    likeCount: stats?.like_count ?? 0,
    lastCheckedAt: lastHistory?.collectedAt ?? null,
    snapshotAt: null,
  };
});

/**
 * 상품 검색 결과 1건 — "지금 특가냐"와 무관하게, 추적 이력이 있는 상품을
 *   현재가 + 구매 판정(🟢/🟡/🔴)과 함께 돌려준다. (검색 유입 → /price/[id])
 */
export interface ProductSearchRow {
  id: number;
  title: string;
  imageUrl: string;
  mallName: string | null;
  platform: string;
  categorySlug: string;
  categoryName: string;
  currentPrice: number;
  unitPrice: string | null;
  verdictIcon: string;
  verdictTitle: string;
  verdictTier: VerdictTier;
  verdictCls: string;
  rate: number;
  trackedDays: number;
  averagePrice: number | null;
  lowestPrice: number;
  averageLabel: string;
  lowestLabel: string;
  lastCheckedAt: string;
}

export interface TrackedProductRow extends ProductSearchRow {
  createdAt: string;
}

/** DB를 읽지 못할 때 정적 사본에서 최근 14일 안에 확인한 상품을 찾는다(최근 확인순). */
async function snapshotRows(limit: number, term = "", category = ""): Promise<TrackedProductRow[]> {
  const index = await getSnapshotIndex();
  if (!index) return [];
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const since = Date.now() - 14 * 86400_000;
  const ids = Object.entries(index.products)
    .filter(([, p]) => p.current && p.lastCheckedAt && (!category || p.categorySlug === category) && Date.parse(p.lastCheckedAt) >= since && usableProductTitle(p.title)
      && productImageQuality(normalizeProductImage(p.imageUrl)) > 0 && words.every((w) => p.title.toLowerCase().includes(w)))
    .sort(([, a], [, b]) => Date.parse(b.lastCheckedAt!) - Date.parse(a.lastCheckedAt!) || (b.observedDays ?? 0) - (a.observedDays ?? 0))
    .slice(0, limit).map(([id]) => Number(id));
  const rows: TrackedProductRow[] = [];
  for (const p of await Promise.all(ids.map(getSnapshotProduct))) {
    if (!p) continue;
    const history = toPricePoints(p.history).filter((pt) => Date.parse(pt.collectedAt) >= Date.now() - 90 * 86400_000);
    const last = history[history.length - 1];
    const stats = last ? priceStats(history, last.price) : null;
    if (!stats) continue;
    const rate = stats.avg30 && stats.avg30 > last.price ? Math.round(((stats.avg30 - last.price) / stats.avg30) * 100) : 0;
    const v = isFreshPriceObservation(last.collectedAt) ? buyVerdict(rate, stats.isLowest, stats.lowestLabel, stats.enoughData) : stalePriceVerdict();
    rows.push({
      id: p.id, title: p.title, imageUrl: normalizeProductImage(p.imageUrl), mallName: canonicalMallName(p.mallName, p.platform),
      platform: p.platform, categorySlug: p.categorySlug, categoryName: p.categoryName, currentPrice: last.price,
      unitPrice: deriveUnitPrice(p.title, last.price, p.unitPrice), verdictIcon: v.icon, verdictTitle: v.title, verdictTier: v.tier,
      verdictCls: v.cls, rate, trackedDays: stats.trackedDays, averagePrice: stats.avg30,
      lowestPrice: stats.trackedDays >= 90 ? (stats.min90 ?? stats.minAll) : stats.minAll,
      averageLabel: averagePeriodLabel(stats.trackedDays), lowestLabel: lowestPeriodLabel(stats.trackedDays),
      lastCheckedAt: last.collectedAt, createdAt: history[0].collectedAt,
    });
  }
  return rows;
}

/** 카테고리 화면의 '가격을 기록 중인 상품'. 정적 사본만 읽으므로 DB 요청이 없다. 지금 평소보다 싼 순서. */
export async function getCategoryProducts(category: string, limit = 24): Promise<TrackedProductRow[]> {
  const rows = (await snapshotRows(120, "", category)).filter((row) => isFreshPriceObservation(row.lastCheckedAt));
  return rows.sort((a, b) => b.rate - a.rate || b.trackedDays - a.trackedDays).slice(0, limit);
}

/**
 * 아직 검증 핫딜이 되지 않은 상품까지 포함한 실제 가격 추적 카탈로그.
 * 판매처 피드에 들어온 상품을 숨기지 않고 현재가·관측 기간과 함께 공개한다.
 */
export const getRecentlyTrackedProducts = cache(async function getRecentlyTrackedProducts(
  limit = 180
): Promise<TrackedProductRow[]> {
  if (!supabase) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 300);
  const selection = "id,title,image_url,mall_name,platform,external_product_id,unit_price,created_at, categories(slug,name)";
  const { data: recent, error } = await supabase
    .from("products")
    .select(selection)
    .order("created_at", { ascending: false })
    .limit(safeLimit);
  if (error || !recent) {
    const saved = await snapshotRows(safeLimit);
    if (saved.length) return saved;
  }
  if (error || !recent) throw new Error(`Product catalog unavailable: ${error?.code ?? "empty response"}`);
  // A product can have been discovered days ago and only receive its first
  // verified MarketBot price today. Include tracked affiliate products even
  // when their original creation date falls outside the recent rows.
  const [major, popular] = await Promise.all([
    supabase.from("products").select(selection).eq("platform", "cps")
      .like("external_product_id", "lp_%").order("created_at", { ascending: false }).limit(300),
    supabase.from("products").select(selection).eq("platform", "cps")
      .like("external_product_id", "pp_%").order("created_at", { ascending: false }).limit(300),
  ]);
  if (major.error || popular.error) throw new Error(`Product catalog unavailable: ${major.error?.code ?? popular.error?.code}`);
  // Surface products whose price was freshly verified even if the product was
  // originally created long before the newest 300 affiliate rows.
  const activeIds = new Set<number>();
  const activeSince = new Date(Date.now() - 6 * 3600_000).toISOString();
  for (let offset = 0; offset < 2000; offset += 1000) {
    const { data: history, error: historyError } = await supabase.from("price_history")
      .select("product_id").gte("collected_at", activeSince)
      .order("collected_at", { ascending: false }).range(offset, offset + 999);
    if (historyError) throw new Error(`Recent product history unavailable: ${historyError.code}`);
    if (!history?.length) break;
    for (const item of history) activeIds.add(item.product_id);
    if (history.length < 1000) break;
  }
  const activeAffiliate: any[] = [];
  const activeList = [...activeIds];
  for (let offset = 0; offset < activeList.length; offset += 100) {
    const { data, error: affiliateError } = await supabase.from("products").select(selection)
      .eq("platform", "cps").in("id", activeList.slice(offset, offset + 100));
    if (affiliateError) throw new Error(`Active affiliate products unavailable: ${affiliateError.code}`);
    if (data) activeAffiliate.push(...data);
  }
  const prods = [...new Map([...(recent as any[]), ...((major.data ?? []) as any[]),
    ...((popular.data ?? []) as any[]), ...activeAffiliate]
    .map(product => [product.id, product])).values()];

  const ids = prods.map((p: any) => p.id);
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const byProduct = await readPriceHistory(ids, since);
  const candidates = new Map<string, { row: TrackedProductRow; imageQuality: number; verifiedFeed: boolean }>();
  const gameSoftware = /(?:steam|스팀\s*(?:키|코드|게임)|pc\s*게임|게임\s*타이틀|(?:ps4|ps5|playstation|플레이스테이션)\s*(?:게임|타이틀|소프트)|(?:닌텐도\s*스위치|nintendo\s*switch)\s*(?:게임|타이틀|소프트))/i;

  for (const p of prods as any[]) {
    if (!p.title || gameSoftware.test(p.title) || !usableProductTitle(p.title)) continue;
    const history = byProduct.get(p.id);
    if (!history?.length) continue;
    const current = history[history.length - 1].price;
    const stats = priceStats(history, current);
    if (!stats || current <= 0) continue;
    const mallName = canonicalMallName(p.mall_name, p.platform);
    const imageUrl = normalizeProductImage(p.image_url);
    const imageQuality = productImageQuality(imageUrl);
    const verifiedFeed = p.platform === 'cps' && /^(?:lp|pp)_[a-z0-9_:-]+$/i.test(p.external_product_id ?? '');
    const fingerprint = `${p.title.replace(/[^0-9a-z가-힣]/gi, "").toLowerCase()}|${(mallName ?? p.platform).toLowerCase()}`;
    const rate = stats.avg30 && stats.avg30 > current
      ? Math.round(((stats.avg30 - current) / stats.avg30) * 100)
      : 0;
    const checkedAt = history[history.length - 1].collectedAt;
    const v = isFreshPriceObservation(checkedAt)
      ? buyVerdict(rate, stats.isLowest, stats.lowestLabel, stats.enoughData)
      : stalePriceVerdict();
    const cat = p.categories;
    const row: TrackedProductRow = {
      id: p.id,
      title: p.title,
      imageUrl,
      mallName,
      platform: p.platform,
      categorySlug: cat?.slug ?? "",
      categoryName: cat?.name ?? "기타",
      currentPrice: current,
      unitPrice: deriveUnitPrice(p.title, current, p.unit_price),
      verdictIcon: v.icon,
      verdictTitle: v.title,
      verdictTier: v.tier,
      verdictCls: v.cls,
      rate,
      trackedDays: stats.trackedDays,
      averagePrice: stats.avg30,
      lowestPrice: stats.trackedDays >= 90 ? (stats.min90 ?? stats.minAll) : stats.minAll,
      averageLabel: averagePeriodLabel(stats.trackedDays),
      lowestLabel: lowestPeriodLabel(stats.trackedDays),
      lastCheckedAt: checkedAt,
      createdAt: p.created_at,
    };
    const existing = candidates.get(fingerprint);
    if (!existing || imageQuality > existing.imageQuality) candidates.set(fingerprint, { row, imageQuality, verifiedFeed });
  }
  return [...candidates.values()]
    .filter((candidate) => candidate.imageQuality > 0 || candidate.verifiedFeed)
    .map((candidate) => candidate.row)
    .sort((a, b) => new Date(b.lastCheckedAt).getTime() - new Date(a.lastCheckedAt).getTime());
});

/**
 * 제목으로 '가격 추적 중인 상품'을 검색한다. 활성 딜만 보는 getDeals와 달리,
 *   딜이 아니어도(가격 원복돼도) 이력만 있으면 잡아 가격 판정을 붙인다.
 *   외부 API 없이 products + price_history(anon 읽기)만으로 동작.
 */
export async function searchProducts(
  q: string,
  limit = 24
): Promise<ProductSearchRow[]> {
  if (!supabase) return [];
  const term = q.trim();
  if (term.length < 2) return [];
  // ilike 와일드카드(%, _)는 이스케이프해 사용자 입력이 패턴으로 새지 않게.
  const pattern = `%${term.replace(/[%_\\]/g, (m) => "\\" + m)}%`;

  const { data: prods, error } = await supabase
    .from("products")
    .select("id,title,image_url,mall_name,platform,external_product_id,unit_price, categories(slug,name)")
    .ilike("title", pattern)
    .limit(40);
  if (error) return snapshotRows(limit, term);
  if (!prods || prods.length === 0) return [];

  const ids = prods.map((p: any) => p.id);
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const byProduct = await readPriceHistory(ids, since);

  const rows: ProductSearchRow[] = [];
  for (const p of prods as any[]) {
    const imageUrl = normalizeProductImage(p.image_url);
    if (!usableProductTitle(p.title ?? "") || (productImageQuality(imageUrl) === 0 &&
        !(p.platform === 'cps' && /^(?:lp|pp)_[a-z0-9_:-]+$/i.test(p.external_product_id ?? '')))) continue;
    const history = byProduct.get(p.id);
    if (!history || history.length === 0) continue; // 이력 없으면 상세가 404 → 제외
    const current = history[history.length - 1].price;
    const stats = priceStats(history, current);
    if (!stats) continue;
    const rate =
      stats.avg30 && stats.avg30 > current
        ? Math.round(((stats.avg30 - current) / stats.avg30) * 100)
        : 0;
    const checkedAt = history[history.length - 1].collectedAt;
    const v = isFreshPriceObservation(checkedAt)
      ? buyVerdict(rate, stats.isLowest, stats.lowestLabel, stats.enoughData)
      : stalePriceVerdict();
    const cat = p.categories;
    rows.push({
      id: p.id,
      title: p.title,
      imageUrl,
      mallName: canonicalMallName(p.mall_name, p.platform),
      platform: p.platform,
      categorySlug: cat?.slug ?? "",
      categoryName: cat?.name ?? "기타",
      currentPrice: current,
      unitPrice: deriveUnitPrice(p.title ?? "", current, p.unit_price),
      verdictIcon: v.icon,
      verdictTitle: v.title,
      verdictTier: v.tier,
      verdictCls: v.cls,
      rate,
      trackedDays: stats.trackedDays,
      averagePrice: stats.avg30,
      lowestPrice: stats.trackedDays >= 90 ? (stats.min90 ?? stats.minAll) : stats.minAll,
      averageLabel: averagePeriodLabel(stats.trackedDays),
      lowestLabel: lowestPeriodLabel(stats.trackedDays),
      lastCheckedAt: checkedAt,
    });
  }

  // 살 만한 것(🟢) → 괜찮음 → 대기 순, 같은 등급이면 하락률 큰 순.
  const order: Record<VerdictTier, number> = { buy: 0, ok: 1, wait: 2 };
  rows.sort(
    (a, b) => order[a.verdictTier] - order[b.verdictTier] || b.rate - a.rate
  );
  return rows.slice(0, limit);
}
