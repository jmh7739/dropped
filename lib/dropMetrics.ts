import { Deal, Platform, PricePoint } from "./types";

type ScoreInput = Pick<
  Deal,
  | "platform"
  | "categorySlug"
  | "discountVsAvg"
  | "discountVsList"
  | "isLowestEver"
  | "likeCount"
  | "clickCount"
  | "baselinePrice"
  | "currentPrice"
  | "trackedDays"
  | "checkedAt"
  | "avg30Price"
  | "avg90Price"
>;

export type DropScoreResult = {
  score: number | null;
  label: string;
  reason: string;
  tone: "hot" | "good" | "ok" | "wait" | "weak";
};

export type TrackingStage = {
  icon: string;
  label: string;
  className: string;
};

/** 추적 기간에 따라 사이트 전체에서 동일하게 쓰는 데이터 성숙도 표시. */
export function trackingStage(trackedDays?: number | null, historyPointCount?: number | null): TrackingStage {
  const days = Math.max(0, trackedDays ?? 0);
  if (days < 7)
    return { icon: "🔵", label: "신규 추적", className: "border-blue-200 bg-blue-50 text-blue-700" };
  if (historyPointCount !== undefined && (historyPointCount ?? 0) < 20)
    return { icon: "🟡", label: "가격 기록 축적 중", className: "border-amber-200 bg-amber-50 text-amber-700" };
  if (days < 30)
    return { icon: "🟡", label: "가격 데이터 축적 중", className: "border-amber-200 bg-amber-50 text-amber-700" };
  if (days < 90)
    return { icon: "🟢", label: "30일 가격판정 가능", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  return { icon: "🏆", label: "90일 가격판정 가능", className: "border-yellow-300 bg-yellow-50 text-yellow-800" };
}

export function averagePeriodLabel(trackedDays?: number | null): string {
  const days = Math.max(1, trackedDays ?? 1);
  return days >= 30 ? "30일 평균" : `추적 ${days}일 평균`;
}

export function lowestPeriodLabel(trackedDays?: number | null): string {
  const days = Math.max(1, trackedDays ?? 1);
  if (days >= 90) return "90일 최저가";
  return `추적 ${days}일 최저가`;
}

/** 홈의 '가격 이력 기준 충족' 최소 게이트. 원본 판매처 재고·옵션 검증을 뜻하지 않는다. */
export function isVerifiedBestDeal(d: Deal): boolean {
  const score = dropScore(d).score ?? 0;
  const checkedAt = d.checkedAt ? new Date(d.checkedAt).getTime() : 0;
  const ageMs = Date.now() - checkedAt;
  const fresh = Number.isFinite(checkedAt) && checkedAt > 0 && ageMs >= 0 && ageMs <= 24 * 3600_000;
  // A seller's list-price discount cannot substitute for a measured average.
  return !d.isCurated && !d.isPriceError && (d.trackedDays ?? 0) >= 14 &&
    (d.historyPointCount ?? 0) >= 20 && Boolean(d.avg30Price && d.avg30Price > d.currentPrice) &&
    fresh && score >= 50 && headlineDropRate(d) >= 5;
}

/** 베스트딜 탭은 전체/국내/해외에 관계없이 같은 가격 이력 기준을 사용한다. */
export function isVerifiedListing(filters: {
  q?: string;
  category?: string;
  ps?: string;
  hot?: boolean;
  sec?: string;
}): boolean {
  return filters.sec === "best" ||
    (!filters.q?.trim() && !filters.category && !filters.ps && !filters.hot);
}

const TRUSTED_PLATFORM_BONUS: Record<Platform, number> = {
  coupang: 8, cps: 7, naver: 6, aliexpress: 2,
};

export function headlineDropRate(d: {
  discountVsAvg: number | null;
  discountVsList: number;
  avg30Price?: number | null;
  avg90Price?: number | null;
  currentPrice?: number;
}): number {
  // 최근에 잠깐 올랐다 내린 가격은 90일 평균보다 싸야 하락으로 본다.
  if (d.avg90Price && d.currentPrice && d.currentPrice >= d.avg90Price) return 0;
  if (d.avg30Price && d.currentPrice && d.avg30Price > d.currentPrice) {
    return Math.round(((d.avg30Price - d.currentPrice) / d.avg30Price) * 100);
  }
  return Math.max(0, d.discountVsAvg ?? d.discountVsList ?? 0);
}

export function averageComparisonText(d: {
  avg30Price?: number | null;
  currentPrice?: number;
  discountVsAvg?: number | null;
}): string {
  if (d.avg30Price && d.currentPrice && d.avg30Price > 0) {
    const difference = ((d.currentPrice - d.avg30Price) / d.avg30Price) * 100;
    const percentage = Math.round(Math.abs(difference) * 10) / 10;
    if (Math.abs(difference) < 0.05) return "추적 평균과 같고";
    return difference < 0
      ? `추적 평균보다 ${percentage}% 낮고`
      : `추적 평균보다 ${percentage}% 높고`;
  }
  if ((d.discountVsAvg ?? 0) > 0) return `추적 평균보다 ${Math.round(d.discountVsAvg! * 10) / 10}% 낮고`;
  return "평균 비교 자료가 부족하고";
}

export function dropBasis(d: {
  discountVsAvg: number | null;
  avg30Price?: number | null;
  currentPrice?: number;
}): "average" | "list" {
  if (d.avg30Price && d.currentPrice && d.avg30Price > d.currentPrice) return "average";
  return d.discountVsAvg !== null && d.discountVsAvg > 0 ? "average" : "list";
}

export function isHealthDeal(d: Pick<Deal, "categorySlug" | "title">): boolean {
  if (d.categorySlug === "health") return true;
  return /비타민|보충제|영양제|콜라겐|프로틴|오메가|유산균|간\s*해독|지방\s*연소|다이어트/i.test(
    d.title
  );
}

export function reliabilityLabel(d: {
  discountVsAvg: number | null;
  checkedAt?: string | null;
  trackedDays?: number | null;
  historyPointCount?: number | null;
}): string {
  if (d.discountVsAvg === null || d.discountVsAvg <= 0) return "데이터 부족";
  if (d.trackedDays) return `가격 추적 ${d.trackedDays}일`;
  if (d.historyPointCount) return `${d.historyPointCount}회 가격 확인`;
  return d.checkedAt ? "자동 가격 관측됨" : "평균가 기준";
}

export function dropScore(d: ScoreInput): DropScoreResult {
  const hasAvg =
    (d.avg30Price != null && d.currentPrice > 0 && d.avg30Price > d.currentPrice) ||
    (d.discountVsAvg !== null && d.discountVsAvg > 0);
  if (!hasAvg && !d.baselinePrice) {
    return {
      score: null,
      label: "데이터 부족",
      reason: "평균 가격 기준이 충분하지 않아 판정을 보류합니다.",
      tone: "weak",
    };
  }

  const rate = headlineDropRate(d);
  const days = d.trackedDays ?? 0;
  // 가격 점수에는 인기·클릭·판매처 인지도를 섞지 않는다. 인기순은
  // hotDealScore에서 별도로 계산하며, 동일 가격 이력은 어느 화면에서도 같다.
  const dropComponent = Math.min(68, rate * 2.25);
  const lowestComponent = d.isLowestEver
    ? days >= 30 ? 14 : days >= 14 ? 7 : 3
    : 0;
  const priceSanityComponent = d.currentPrice >= 1000 ? 8 : 3;
  const healthPenalty = d.categorySlug === "health" ? 10 : 0;
  const confidencePenalty =
    days >= 30 ? 0 : days >= 14 ? 5 : days >= 7 ? 12 : 20;
  const observedAt = d.checkedAt ? new Date(d.checkedAt).getTime() : NaN;
  const staleHours = (Date.now() - observedAt) / 3600000;
  if (!Number.isFinite(staleHours) || staleHours < 0 || staleHours > 72) {
    return {
      score: null,
      label: "가격 재확인 필요",
      reason: Number.isFinite(staleHours) && staleHours > 72
        ? `마지막 가격 확인이 ${Math.floor(staleHours / 24)}일 전입니다. 현재 구매 판단은 판매 페이지에서 가격을 다시 확인한 뒤 결정하세요.`
        : "마지막 가격 관측 시각을 확인할 수 없습니다. 판매 페이지에서 가격을 다시 확인한 뒤 결정하세요.",
      tone: "weak",
    };
  }
  const stalePenalty = staleHours > 24 ? Math.min(15, Math.round((staleHours - 24) / 6)) : 0;
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        dropComponent +
          lowestComponent +
          priceSanityComponent -
          healthPenalty -
          confidencePenalty -
          stalePenalty
      )
    )
  );

  const aboveUsual = d.avg90Price != null && d.avg90Price > 0 && d.currentPrice >= d.avg90Price && (d.avg30Price ?? 0) > d.currentPrice;
  const summary = aboveUsual
    ? `최근 30일 평균보다는 낮지만 90일 평균 이상이며, ${days}일 동안 추적한 가격입니다.`
    : `${averageComparisonText(d)} ${days}일 동안 추적한 가격입니다.`;
  if (days < 7) {
    return {
      score,
      label: "데이터 수집 중",
      reason: "추적 기간이 짧아 가격 판정을 보류합니다.",
      tone: "weak",
    };
  }
  if (score >= 80) return { score, label: "하락폭 매우 큼", reason: `${summary} 자동 관측 이력상 하락폭이 매우 큰 구간입니다.`, tone: "hot" };
  if (score >= 60) return { score, label: "하락폭 큼", reason: `${summary} 자동 관측 이력상 하락폭이 큰 구간입니다.`, tone: "good" };
  if (score >= 40) return { score, label: "하락폭 보통", reason: `${summary} 자동 관측 이력과 최신성을 종합하면 하락폭이 보통인 구간입니다.`, tone: "ok" };
  return { score, label: "하락폭 작음", reason: `${summary} 자동 관측 이력상 하락폭이 작은 구간입니다.`, tone: "wait" };
}

export function dataConfidence(d: Pick<Deal, "trackedDays" | "checkedAt" | "platform">): number {
  const days = d.trackedDays ?? 0;
  let score = 0;
  if (days >= 30) score += 50;
  else if (days >= 14) score += 35;
  else if (days >= 7) score += 15 + Math.min(20, (days - 7) * 3);
  else score += days * 2;

  if (d.checkedAt) {
    const hours = (Date.now() - new Date(d.checkedAt).getTime()) / 3600000;
    if (hours <= 6) score += 30;
    else if (hours <= 24) score += 22;
    else if (hours <= 48) score += 12;
    else score += 5;
  }

  const trust: Record<string, number> = { coupang: 20, cps: 18, naver: 16, aliexpress: 10 };
  score += trust[d.platform] ?? 12;
  return Math.min(100, score);
}

export function hotDealScore(d: ScoreInput): number {
  const score = dropScore(d).score ?? 0;
  const rate = headlineDropRate(d);
  const trusted = TRUSTED_PLATFORM_BONUS[d.platform] ?? 4;
  const engagement = Math.min(36, Math.log1p(Math.max(0, d.clickCount)) * 9 + Math.log1p(Math.max(0, d.likeCount)) * 11);
  const healthPenalty = d.categorySlug === "health" ? 30 : 0;
  const base = score * 1.6 + rate * 2.2 + trusted + engagement - healthPenalty;
  const days = d.trackedDays ?? 0;
  const confMultiplier =
    days >= 30 ? 1.15 : days >= 14 ? 1.05 : days >= 10 ? 1.0 : days >= 7 ? 0.9 : 0.6;
  return base * confMultiplier;
}

export function limitHealthDeals<T extends Pick<Deal, "categorySlug" | "title">>(
  deals: T[],
  maxHealth = 1
): T[] {
  let health = 0;
  return deals.filter((deal) => {
    if (!isHealthDeal(deal)) return true;
    health += 1;
    return health <= maxHealth;
  });
}

export function historyWindowStats(history: PricePoint[], current: number) {
  if (!history.length) return null;
  const newest = Math.max(...history.map((h) => new Date(h.collectedAt).getTime()));
  const inWindow = (days: number) =>
    history
      .filter((h) => newest - new Date(h.collectedAt).getTime() <= days * 86400000)
      .map((h) => h.price);
  const values = history.map((h) => h.price);
  const sorted = [...values, current].sort((a, b) => a - b);
  const rank = sorted.filter((v) => v <= current).length;
  const percentile = Math.round((rank / sorted.length) * 100);
  const p90 = inWindow(90);
  return {
    min90: p90.length ? Math.min(...p90) : null,
    max90: p90.length ? Math.max(...p90) : null,
    percentile,
  };
}
