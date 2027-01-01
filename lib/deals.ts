import { supabase } from "./supabase";
import { withTtlCache } from "./ttlCache";
import { Deal, PricePoint, HOT_LIKE_THRESHOLD } from "./types";
import { headlineDropRate, hotDealScore, dropScore } from "./dropMetrics";
import { readPriceHistory } from "./priceHistory";
import { getFeedDeals, getSnapshotIndex, getSnapshotProduct, toPricePoints } from "./priceSnapshot";
import { listDiscountRate } from "./format";
import { deriveUnitPrice } from "./unitPrice";
import { priceStats } from "./priceReport";

// The listing reads price history separately. Asking the view for its aggregate
// columns repeats an all-history lateral aggregate for every active product.
const DEAL_LIST_COLUMNS = "deal_id,current_price,list_price,baseline_price,discount_vs_avg,discount_vs_list,is_lowest_ever,is_price_error,status,detected_at,ended_at,product_id,platform,mall_name,shipping_fee,title,image_url,affiliate_url,product_url,category_slug,category_name,like_count,click_count,unit_price,checked_at";

export type SortKey =
  | "discount" // 하락률 높은순 (기본)
  | "popular" // 인기순 (클릭·좋아요) = '추천'
  | "score" // 가격 점수 높은순
  | "discount_asc" // 할인률 낮은순
  | "price_asc" // 가격 낮은순
  | "price_desc" // 가격 높은순
  | "recent"; // 최신순

export const DEAL_SORTS: { key: SortKey; label: string }[] = [
  { key: "discount", label: "가격이력 우선" },
  { key: "popular", label: "인기순" },
  { key: "discount_asc", label: "할인률 낮은순" },
  { key: "price_asc", label: "가격 낮은순" },
  { key: "price_desc", label: "가격 높은순" },
  { key: "recent", label: "최신순" },
];

/** DB 행 → Deal 매핑 */
export function rowToDeal(row: any, history: PricePoint[]): Deal {
  const listPrice = Number(row.list_price ?? 0);
  // v_active_deals can retain an earlier hot_deals price after price_history
  // has recorded a newer observation. The product detail uses this same history.
  const lastObservation = history[history.length - 1];
  const rowCheckedAt = Date.parse(row.checked_at ?? row.updated_at ?? "");
  const observationAt = Date.parse(lastObservation?.collectedAt ?? "");
  const useObservation = lastObservation && Number.isFinite(observationAt)
    && (!Number.isFinite(rowCheckedAt) || observationAt >= rowCheckedAt);
  const currentPrice = Number(useObservation ? lastObservation.price : row.current_price ?? 0);
  const stats = history.length ? priceStats(history, currentPrice) : null;
  return {
    id: row.deal_id,
    productId: row.product_id,
    platform: row.platform,
    mallName: row.mall_name ?? null,
    shippingFee: row.shipping_fee ?? null,
    unitPrice: deriveUnitPrice(row.title ?? "", currentPrice, row.unit_price),
    title: row.title,
    imageUrl: row.image_url ?? "",
    affiliateUrl: row.affiliate_url ?? row.product_url ?? "#",
    productUrl: row.product_url ?? "#",
    categorySlug: row.category_slug ?? "",
    categoryName: row.category_name ?? "기타",
    listPrice,
    currentPrice,
    baselinePrice: row.baseline_price ?? 0,
    discountVsList: listDiscountRate(listPrice, currentPrice),
    discountVsAvg: stats?.avg30 != null && stats.avg30 > 0
      ? Math.round(((stats.avg30 - currentPrice) / stats.avg30) * 100)
      : row.discount_vs_avg != null ? Number(row.discount_vs_avg) : null,
    isLowestEver: stats?.isLowest ?? Boolean(row.is_lowest_ever),
    isPriceError: Boolean(row.is_price_error),
    status: row.status,
    detectedAt: row.detected_at,
    endedAt: row.ended_at,
    checkedAt: useObservation ? lastObservation.collectedAt : row.checked_at ?? row.updated_at ?? null,
    avg30Price: stats?.avg30 ?? (row.avg30_price != null ? Number(row.avg30_price) : null),
    avg90Price: stats?.avg90 ?? null,
    min90Price: stats?.min90 ?? (row.min90_price != null ? Number(row.min90_price) : null),
    max90Price: stats?.max90 ?? (row.max90_price != null ? Number(row.max90_price) : null),
    // DB 뷰는 경과일을 ceil()로 집계한다. 89일 몇 시간이 90일로 보이는
    // 과장을 피하려고 화면에서는 완료된 일수만 보수적으로 표시한다.
    trackedDays: row.tracked_days != null
      ? Math.max(1, Number(row.tracked_days) - 1)
      : stats?.trackedDays ?? null,
    historyPointCount:
      row.history_points != null ? Number(row.history_points) : stats?.observedDays ?? null,
    history,
    likeCount: Number(row.like_count ?? 0),
    clickCount: Number(row.click_count ?? 0),
    // baseline 없음 = 가격추적 급락딜이 아닌 'MD 추천 특가'(국내몰 큐레이션)
    isCurated: row.baseline_price == null,
  };
}

/** 판매처 가격과 저장된 할인율이 서로 맞지 않거나 과도한 정가 할인인 신규 상품은 공개하지 않는다. */
export function isTrustworthyCuratedPrice(row: any): boolean {
  const computed = listDiscountRate(row.list_price, row.current_price);
  const stored = Number(row.discount_vs_list ?? 0);
  if (computed < 10 || computed > 75) return false;
  return stored <= 0 || Math.abs(stored - computed) <= 3;
}

const ACTIVE_CHECK_MAX_AGE_MS = 72 * 60 * 60 * 1000;

function recentlyChecked(deal: Deal, now = Date.now()): boolean {
  const checked = Date.parse(deal.checkedAt ?? deal.detectedAt);
  return Number.isFinite(checked) && now - checked <= ACTIVE_CHECK_MAX_AGE_MS;
}

export function sortDealList(deals: Deal[], sort: SortKey): Deal[] {
  // 종료된 딜은 항상 맨 뒤로
  const active = deals.filter((d) => d.status !== "ended");
  const ended = deals.filter((d) => d.status === "ended");
  return [...sortActive(active, sort), ...sortActive(ended, sort)];
}

function headlineRate(d: Deal): number {
  return headlineDropRate(d);
}

function popScore(d: Deal): number {
  return hotDealScore(d);
}

function sortActive(deals: Deal[], sort: SortKey): Deal[] {
  const arr = [...deals];
  switch (sort) {
    case "popular":
      return arr.sort((a, b) => popScore(b) - popScore(a));
    case "score":
      return arr.sort(
        (a, b) => (dropScore(b).score ?? -1) - (dropScore(a).score ?? -1)
      );
    case "recent":
      // 사용자가 카드에서 보는 "확인" 시간 기준 최신순.
      // 감지 시간(detectedAt)만 쓰면 오래전에 감지된 딜이 방금 확인됐어도
      // 아래로 밀려 "최신순이 아닌 것처럼" 보인다.
      return arr.sort((a, b) => {
        const t =
          new Date(b.checkedAt ?? b.detectedAt).getTime() -
          new Date(a.checkedAt ?? a.detectedAt).getTime();
        if (t !== 0) return t;
        const detected =
          new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime();
        return detected !== 0 ? detected : headlineRate(b) - headlineRate(a);
      });
    case "discount_asc":
      return arr.sort((a, b) => headlineRate(a) - headlineRate(b));
    case "price_asc":
      return arr.sort((a, b) => a.currentPrice - b.currentPrice);
    case "price_desc":
      return arr.sort((a, b) => b.currentPrice - a.currentPrice);
    case "discount":
    default:
      // 판매처가 제시한 큰 정가 할인보다 실제 가격 이력이 쌓인 상품을 먼저 보여준다.
      // 같은 신뢰 구간 안에서만 하락률을 비교해 신규 -80% 상품이 홈을 지배하지 않게 한다.
      return arr.sort((a, b) => {
        const maturity = (deal: Deal) => {
          const days = deal.trackedDays ?? 0;
          const points = deal.historyPointCount ?? 0;
          if (!deal.isCurated && days >= 90 && points >= 20) return 4;
          if (!deal.isCurated && days >= 30 && points >= 20) return 3;
          if (!deal.isCurated && days >= 14 && points >= 10) return 2;
          if (!deal.isCurated && points > 0) return 1;
          return 0;
        };
        const confidence = maturity(b) - maturity(a);
        if (confidence !== 0) return confidence;
        const domestic = Number(b.platform !== "aliexpress") - Number(a.platform !== "aliexpress");
        if (domestic !== 0) return domestic;
        const rate = headlineRate(b) - headlineRate(a);
        if (rate !== 0) return rate;
        return (dropScore(b).score ?? -1) - (dropScore(a).score ?? -1);
      });
  }
}

function titleWords(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\w가-힯ㄱ-ㅣ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );
}

function wordSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / Math.min(a.size, b.size);
}

function charBigrams(title: string): Set<string> {
  const clean = title.toLowerCase().replace(/[^가-힯a-z0-9]/g, "");
  const grams = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) grams.add(clean.slice(i, i + 2));
  return grams;
}

function bigramSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size < 3 || b.size < 3) return 0;
  let common = 0;
  for (const g of a) if (b.has(g)) common++;
  return common / Math.min(a.size, b.size);
}

function isSimilar(
  wordsA: Set<string>, bigramsA: Set<string>,
  wordsB: Set<string>, bigramsB: Set<string>,
): boolean {
  return wordSimilarity(wordsA, wordsB) >= 0.5 || bigramSimilarity(bigramsA, bigramsB) >= 0.4;
}

function dedupSimilar(deals: Deal[], sort: SortKey = "discount"): Deal[] {
  // 같은 몰(플랫폼) 안에서만 유사중복(같은 상품 중복 리스팅)을 제거한다.
  //   다른 몰의 같은 상품은 가격·링크가 다른 별개 딜이라 유지 → 교차몰 오병합 방지.
  const byPlatform = new Map<string, Deal[]>();
  for (const deal of deals) {
    const arr = byPlatform.get(deal.platform);
    if (arr) arr.push(deal);
    else byPlatform.set(deal.platform, [deal]);
  }

  const out: Deal[] = [];
  for (const group of byPlatform.values()) {
    // 중복 묶음에서 남길 대표:
    // - 최신순에서는 가장 최근 확인된 상품을 남겨야 사용자가 기대하는 정렬과 맞다.
    // - 그 외에는 DROP 점수(하락률·신뢰도) 높은 것 우선.
    group.sort((a, b) => {
      if (sort === "recent") {
        const t =
          new Date(b.checkedAt ?? b.detectedAt).getTime() -
          new Date(a.checkedAt ?? a.detectedAt).getTime();
        if (t !== 0) return t;
      }
      const s = hotDealScore(b) - hotDealScore(a);
      return s !== 0 ? s : new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime();
    });
    const keptWords: Set<string>[] = [];
    const keptBigrams: Set<string>[] = [];
    for (const deal of group) {
      const words = titleWords(deal.title);
      const bigrams = charBigrams(deal.title);
      const isDup = keptWords.some((kw, i) => isSimilar(words, bigrams, kw, keptBigrams[i]));
      if (isDup) continue;
      out.push(deal);
      keptWords.push(words);
      keptBigrams.push(bigrams);
    }
  }

  // 최종 정렬은 호출부의 sortDeals/sortActive가 다시 하므로 순서는 그대로 반환.
  return out;
}

export function diversifyTop(sorted: Deal[], limit: number, maxPerCat = 2): Deal[] {
  const result: Deal[] = [];
  const catCount: Record<string, number> = {};
  const keptWords: Set<string>[] = [];
  const keptBigrams: Set<string>[] = [];

  for (const deal of sorted) {
    if (result.length >= limit) break;
    const cat = deal.categorySlug || "other";
    if ((catCount[cat] || 0) >= maxPerCat) continue;

    const words = titleWords(deal.title);
    const bigrams = charBigrams(deal.title);
    const isDup = keptWords.some((kw, i) => isSimilar(words, bigrams, kw, keptBigrams[i]));
    if (isDup) continue;

    result.push(deal);
    catCount[cat] = (catCount[cat] || 0) + 1;
    keptWords.push(words);
    keptBigrams.push(bigrams);
  }
  return result;
}

// 가격 '상태' 필터 — 상품종류가 아니라 "얼마나 싼가"로 거른다(Dropped의 핵심).
export type PriceStatusKey = "plunge" | "lowest" | "bigdrop" | "fresh";
export const PRICE_STATUS: { key: PriceStatusKey; label: string }[] = [
  { key: "plunge", label: "지금 급락" },
  { key: "lowest", label: "추적 최저가" },
  { key: "bigdrop", label: "💸 많이 하락" },
  { key: "fresh", label: "⏱ 방금 떨어짐" },
];

function matchesPriceStatus(d: Deal, ps: PriceStatusKey): boolean {
  const r = headlineRate(d);
  switch (ps) {
    case "plunge":
      return r >= 25;
    case "lowest":
      return d.isLowestEver || Boolean(d.min90Price && d.currentPrice <= d.min90Price);
    case "bigdrop":
      return r >= 15;
    case "fresh":
      return Date.now() - new Date(d.detectedAt).getTime() <= 6 * 3600 * 1000;
  }
}

export interface GetDealsOpts {
  category?: string; // slug
  sort?: SortKey;
  hotOnly?: boolean; // 인기딜(좋아요 임계값 이상)만
  q?: string; // 상품명 검색어
  priceStatus?: PriceStatusKey; // 가격 상태 필터
  scope?: "domestic" | "overseas";
}

/** 홈/카테고리 리스트용 딜 목록 (그래프 이력은 상세에서만 로드) */
export async function getDeals(opts: GetDealsOpts = {}): Promise<Deal[]> {
  // Search terms are unbounded, so only the fixed listing filters are cached.
  if (opts.q?.trim()) return loadDeals(opts);
  const { category, sort, hotOnly, priceStatus, scope } = opts;
  const key = `deals:${JSON.stringify([category, sort, hotOnly, priceStatus, scope])}`;
  return [...await withTtlCache(key, DEAL_LIST_TTL_MS, () => loadDeals(opts))];
}

const DEAL_LIST_TTL_MS = 60_000;
const ACTIVE_ROWS_TTL_MS = 300_000;

/**
 * All active deal rows (list columns only), read once per five minutes per isolate.
 * "drop" = price-drop deals (baseline set), "curated" = MD picks (no baseline).
 */
async function activeDealRows(kind: "drop" | "curated" | "all"): Promise<any[]> {
  const rows = await withTtlCache("active-deal-rows", ACTIVE_ROWS_TTL_MS, async () => {
    if (!supabase) return [];
    const out: any[] = [];
    for (let offset = 0; offset < 5000; offset += 1000) {
      const { data, error } = await supabase.from("v_active_deals").select(DEAL_LIST_COLUMNS)
        .eq("status", "active").order("deal_id", { ascending: true }).range(offset, offset + 999);
      if (error || !data) {
        // DB가 멈춘 동안에는 수집기가 파일로 남긴 최근 관측을 쓴다. 그것도 없으면 실패로 알린다.
        const feed = await getFeedDeals();
        if (feed) return feed;
        throw new Error(`Deal listing unavailable: ${error?.code ?? "empty response"}`);
      }
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  });
  if (kind === "all") return rows;
  return rows.filter((row) => (kind === "curated" ? row.baseline_price == null : row.baseline_price != null));
}

async function loadDeals(opts: GetDealsOpts): Promise<Deal[]> {
  const { category, sort = "discount", hotOnly = false, q, priceStatus, scope } = opts;
  const term = q?.trim().toLowerCase();

  // Supabase 미연결 시 빈 목록 (가짜 데이터 없음)
  if (!supabase) return [];

  // One read of the active list serves every category, filter and search term
  // (filtered here), so a page view or a rebuild does not repeat the same query.
  const data = (await activeDealRows("drop")).filter((row) =>
    (!category || row.category_slug === category) &&
    (!hotOnly || Number(row.like_count ?? 0) >= HOT_LIKE_THRESHOLD) &&
    (!term || String(row.title ?? "").toLowerCase().includes(term)) &&
    (scope !== "domestic" || row.platform !== "aliexpress") &&
    (scope !== "overseas" || row.platform === "aliexpress"));
  // DB 상태가 active여도 수집기가 멈추면 품절·종료 상품이 계속 남을 수 있다.
  // 최근 72시간 안에 판매 페이지가 다시 확인된 상품만 목록에 노출한다.
  const history = await readPriceHistory(data.map(row => Number(row.product_id)), new Date(Date.now() - 90 * 86400000).toISOString());
  let deals = data.map((row) => rowToDeal(row, history.get(Number(row.product_id)) ?? [])).filter((deal) => recentlyChecked(deal));
  // 가격 상태 필터는 종료딜엔 의미없음 → 활성만 대상으로 거른다.
  if (priceStatus)
    deals = deals.filter(
      (d) => d.status !== "ended" && matchesPriceStatus(d, priceStatus)
    );
  deals = dedupSimilar(deals, sort);
  return sortDealList(deals, sort);
}

/** 국내몰 추천 특가(MD 큐레이션 = baseline 없는 활성 딜). 카테고리 필터·정렬 지원. */
export async function getCuratedDeals(
  sort: SortKey = "recent",
  category?: string
): Promise<Deal[]> {
  if (!supabase) return [];
  const data = (await activeDealRows("curated")).filter((row) => !category || row.category_slug === category);
  const deals = dedupSimilar(
    data.filter(isTrustworthyCuratedPrice).map((row) => rowToDeal(row, [])).filter((deal) => recentlyChecked(deal)),
    sort,
  );
  return sortActive(deals, sort);
}

/** 상세 페이지용: 딜 1건 + 가격 이력 */
export async function getDeal(id: number): Promise<Deal | null> {
  if (!supabase) return null;

  const { data: row } = await supabase
    .from("v_active_deals")
    .select("*")
    .eq("deal_id", id)
    .single();
  if (!row) {
    const { data: archived } = await supabase
      .from("hot_deals")
      .select("*, products(*, categories(slug, name))")
      .eq("id", id)
      .single();
    if (!archived) return null;

    const product = (archived as any).products ?? {};
    const category = product.categories ?? {};
    const { data: stats } = await supabase
      .from("deal_stats")
      .select("like_count, click_count")
      .eq("product_id", product.id)
      .single();

    const joined = {
      ...archived,
      deal_id: archived.id,
      product_id: product.id,
      platform: product.platform,
      mall_name: product.mall_name,
      shipping_fee: product.shipping_fee,
      unit_price: product.unit_price,
      title: product.title,
      image_url: product.image_url,
      affiliate_url: product.affiliate_url,
      product_url: product.product_url,
      category_slug: category.slug,
      category_name: category.name,
      like_count: stats?.like_count ?? 0,
      click_count: stats?.click_count ?? 0,
    };
    return rowToDeal(
      joined,
      await getPriceHistory(Number(product.id))
    );
  }

  return rowToDeal(row, await getPriceHistory(row.product_id));
}

async function getPriceHistory(productId: number): Promise<PricePoint[]> {
  return (await readPriceHistory([productId])).get(productId) ?? [];
}

/** 같은 카테고리 관련 딜 — 중복 제거 + DROP 점수 좋은 순 */
export async function getRelatedDeals(
  categorySlug: string,
  excludeProductId: number,
  limit = 6,
  referenceTitle = "",
): Promise<Deal[]> {
  if (!supabase || !categorySlug) return [];
  // Shares the cached active list with the listings instead of one query per product page.
  const data = (await activeDealRows("all"))
    .filter((row) => row.category_slug === categorySlug && Number(row.product_id) !== excludeProductId);
  // A second tracking row for the same visible product can carry a different
  // observation age and price. Do not present it as an alternative deal.
  const titleKey = (title: string) => title.normalize('NFKC').toLocaleLowerCase('ko').replace(/[^0-9a-z가-힣]+/gi, '');
  const referenceKey = titleKey(referenceTitle);
  const deals = data.map((row) => rowToDeal(row, []))
    .filter((deal) => !referenceKey || titleKey(deal.title) !== referenceKey);
  const families = [
    /삼다수|생수|먹는\s*샘물|광천수|미네랄\s*워터|무라벨\s*(?:생수|물)/,
    /방향제|디퓨저|탈취제/,
    /블랙박스|대시캠|dashcam|70mai/i,
    /점프스타터|배터리|긴급시동/,
    /에어\s*더스터|압축\s*공기|키보드\s*클리너|먼지\s*제거기/,
    /키보드|키캡|기계식|저소음\s*축/,
    /충전기|보조배터리|충전\s*케이블|멀티포트/,
    /태블릿|휴대용\s*모니터|포터블\s*모니터/,
    /ssd|외장하드|메모리카드|저장장치/i,
    /키친타올|화장지|휴지|티슈/,
    /새우|수산|오징어|생선|해산물/,
    /세제|섬유유연제|세탁/,
    /청소기|밀대|걸레|청소포/,
    /냄비|프라이팬|후라이팬|조리도구/,
  ];
  const referenceFamily = families.find((pattern) => pattern.test(referenceTitle));
  const keywords = (title: string) => new Set(
    title
      .toLocaleLowerCase('ko')
      .replace(/[^0-9a-z가-힣]+/gi, ' ')
      .split(/\s+/)
      .filter((word) => word.length >= 2 && !['무료배송', '국내배송', '정품', '공식', '특가', '할인', '세트', '상품', '굿즈', '스티커', '피규어'].includes(word)),
  );
  const referenceKeywords = keywords(referenceTitle);
  const sharesKeyword = (title: string) => {
    if (!referenceKeywords.size) return false;
    const candidate = keywords(title);
    return [...referenceKeywords].filter((word) => candidate.has(word)).length >= 2;
  };
  const comparable = referenceFamily
    ? deals.filter((deal) => referenceFamily.test(deal.title))
    : deals.filter((deal) => sharesKeyword(deal.title));
  // Price statistics for the score come from the static snapshot (no database read).
  const rowsById = new Map(data.map((row) => [Number(row.product_id), row]));
  const scored = await Promise.all(comparable.map(async (deal) => {
    const snap = await getSnapshotProduct(deal.productId).catch(() => null);
    const row = rowsById.get(deal.productId);
    return snap?.history.length && row ? rowToDeal(row, toPricePoints(snap.history)) : deal;
  }));
  return diversifyTop(
    scored.sort((a, b) => hotDealScore(b) - hotDealScore(a)),
    limit,
    limit,
  );
}

/** 가장 최근 가격 수집 시각(ISO) — "실시간 추적 중"을 보여주기 위함. */
export async function getLastPriceUpdate(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase
    .from("price_history")
    .select("collected_at")
    .order("collected_at", { ascending: false })
    .limit(1);
  return data?.[0]?.collected_at ?? (await getSnapshotIndex())?.feedAt ?? null;
}
