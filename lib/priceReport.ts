import type { PricePoint } from "./types";

/**
 * 가격 리포트 — 자동 관측 가격의 위치를 설명하기 위한 통계 + 하락폭 판정.
 * 상품 이력(price_history)에서 기간별 평균·최저와 실제 추적기간을 계산한다.
 */
export type PriceStats = {
  current: number;
  avg7: number | null;
  avg30: number | null;
  avg90: number | null;
  min30: number | null;
  min90: number | null;
  max90: number | null;
  minAll: number;
  points: number;
  /** 실제 수집 횟수와 별개인, 가격을 한 번 이상 확인한 날짜 수. */
  observedDays: number;
  trackedDays: number;
  percentile: number;
  isLowest: boolean; // 현재가가 추적기간 내 최저
  /** 관측한 기간 내 최저: 추적 기간이 길어져도 역대 전체를 단정하지 않는다. */
  lowestLabel: string;
  enoughData: boolean; // 판정을 신뢰할 만큼 이력이 쌓였나
};

export function dailyPricePoints(history: PricePoint[], now = Date.now()): PricePoint[] {
  const days = new Map<string, PricePoint[]>();
  for (const point of history) {
    const time = Date.parse(point.collectedAt);
    if (!Number.isFinite(time) || time > now || !Number.isFinite(point.price) || point.price <= 0) continue;
    const day = new Date(time + 9 * 3600000).toISOString().slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), point]);
  }
  return [...days.values()].map(points => {
    const values = points.map(p => p.price).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    return { price: values.length % 2 ? values[middle] : Math.round((values[middle - 1] + values[middle]) / 2), collectedAt: new Date(Math.max(...points.map(p => Date.parse(p.collectedAt)))).toISOString() };
  }).sort((a, b) => Date.parse(a.collectedAt) - Date.parse(b.collectedAt));
}

export function priceStats(
  history: PricePoint[],
  current: number
): PriceStats | null {
  if (!history.length || !Number.isFinite(current) || current <= 0) return null;
  const now = Date.now();
  const pts = history.map((h) => ({
    p: h.price,
    t: new Date(h.collectedAt).getTime(),
  })).filter(h => Number.isFinite(h.p) && h.p > 0 && Number.isFinite(h.t) && h.t <= now);
  if (!pts.length) return null;
  const prices = pts.map((x) => x.p);
  // 같은 날 30분마다 같은 가격을 수집해도 그 날의 가중치가 커지지 않도록
  // 한국 날짜별 중앙값 하나를 대표 가격으로 사용한다.
  const daily = dailyPricePoints(history, now).map(point => ({ p: point.price, t: Date.parse(point.collectedAt) }));
  const within = (d: number) =>
    daily.filter((x) => now - x.t <= d * 86400000).map((x) => x.p);
  const avg = (a: number[]) =>
    a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null;

  const p30 = within(30);
  const p90 = within(90);
  const minAll = Math.min(...prices, current);
  // 동일 가격이 여러 번 관측되어도 최저가의 위치가 100%로 뒤집히지 않게 한다.
  const dailyPrices = daily.map((x) => x.p);
  const lowerCount = dailyPrices.filter((p) => p < current).length;
  const trackedDays = Math.max(
    1,
    Math.floor((Math.max(...pts.map(x => x.t)) - Math.min(...pts.map(x => x.t))) / 86400000)
  );

  return {
    current,
    avg7: avg(within(7)),
    avg30: avg(p30),
    avg90: avg(p90),
    min30: p30.length ? Math.min(...p30) : null,
    min90: p90.length ? Math.min(...p90) : null,
    max90: p90.length ? Math.max(...p90) : null,
    minAll,
    points: prices.length,
    observedDays: daily.length,
    trackedDays,
    percentile: Math.round((lowerCount / dailyPrices.length) * 100),
    isLowest: current <= minAll,
    lowestLabel: trackedDays >= 90 ? "90일 최저가" : `추적 ${trackedDays}일 최저가`,
    enoughData: daily.length >= 14 && trackedDays >= 14,
  };
}

/**
 * 평균 대비 하락률(%). 최근 30일 평균보다 싸도 90일 평균 이상이면 0으로 본다:
 * 잠깐 올랐다 내린 가격을 '하락폭 큼'이라고 부르지 않기 위해서다.
 */
export function averageDiscount(stats: Pick<PriceStats, "current" | "avg30" | "avg90">): number {
  const { current, avg30, avg90 } = stats;
  if (!avg30 || avg30 <= current || (avg90 != null && current >= avg90)) return 0;
  return Math.round(((avg30 - current) / avg30) * 100);
}

export function isPricePageIndexable(enoughData: boolean, observedAt: string | null, now = Date.now()): boolean {
  const checked = observedAt ? Date.parse(observedAt) : NaN;
  return enoughData && Number.isFinite(checked) && checked <= now && now - checked <= 14 * 86400000;
}

export type VerdictTier = "buy" | "ok" | "wait";
export type Verdict = {
  tier: VerdictTier;
  icon: string;
  title: string;
  reason: string;
  cls: string; // 배너 색
};

export function isFreshPriceObservation(checkedAt: string | null | undefined, now = Date.now()): boolean {
  const checked = checkedAt ? Date.parse(checkedAt) : NaN;
  return Number.isFinite(checked) && checked <= now + 5 * 60_000 && now - checked <= 48 * 3600_000;
}

export function stalePriceVerdict(): Verdict {
  return {
    tier: "wait", icon: "⚪", title: "가격 재확인 필요",
    reason: "최근 48시간 안에 확인된 가격이 아닙니다. 판매 페이지에서 현재 가격을 확인하세요.",
    cls: "border-gray-300 bg-gray-100 text-gray-700",
  };
}

/**
 * 최종 판정. rate = 대표 하락률(급락딜=평균대비, 국내몰=원가대비).
 *   충분한 데이터가 있고 현재가가 최저면 🟢, 아니면 하락폭으로 🟢/🟡/🔴.
 */
export function buyVerdict(
  rate: number,
  isLowest: boolean,
  lowestLabel: string,
  enoughData: boolean
): Verdict {
  const d = Math.round(rate);
  const BUY = "border-emerald-300 bg-emerald-50 text-emerald-900";
  const OK = "border-amber-300 bg-amber-50 text-amber-900";
  const WAIT = "border-rose-300 bg-rose-50 text-rose-900";

  if (!enoughData) {
    if (rate >= 10)
      return {
        tier: "ok",
        icon: "🟡",
        title: "데이터 수집 중",
        reason: "아직 추적 기간이 짧아 가격 판정이 제한적입니다.",
        cls: OK,
      };
    return {
      tier: "wait",
      icon: "🔴",
      title: "데이터 수집 중",
      reason: "추적 기간이 짧아 가격 판정이 제한적입니다.",
      cls: WAIT,
    };
  }
  if (isLowest && rate >= 4)
    return {
      tier: "buy",
      icon: "🟢",
      title: rate >= 15 ? "하락폭 큼" : "평균보다 낮음",
      reason: `${lowestLabel} · 평균보다 ${d}% 저렴`,
      cls: BUY,
    };
  if (rate >= 15)
    return {
      tier: "buy",
      icon: "🟢",
      title: "하락폭 큼",
      reason: `평균보다 ${d}% 저렴`,
      cls: BUY,
    };
  if (rate >= 6)
    return {
      tier: "ok",
      icon: "🟡",
      title: "평균보다 낮음",
      reason: `평균보다 ${d}% 저렴`,
      cls: OK,
    };
  return {
    tier: "wait",
    icon: "🔴",
      title: "하락폭 작음",
    reason:
      rate > 0 ? `평균보다 ${d}%로 큰 차이 없음` : "지금은 싸지 않은 편",
    cls: WAIT,
  };
}

/**
 * Deal(홈/베스트딜 카드용) → 최종 구매 판정. 상세페이지와 '같은' buyVerdict를
 *   써서 홈 카드와 상세의 판정이 모순되지 않게 한다(단일 source of truth).
 *   카드엔 전체 이력이 없으므로 집계값(avg30/discountVsAvg/추적일/이력수)으로 계산.
 *   ⚠️ 큐레이션(정가대비) 딜은 평소가 추적이 아니라 대상 아님 → 호출부에서 제외.
 */
export function dealVerdict(d: {
  avg90Price?: number | null;
  discountVsAvg: number | null;
  avg30Price: number | null;
  currentPrice: number;
  isLowestEver: boolean;
  trackedDays: number | null;
  historyPointCount: number | null;
}): Verdict {
  const days = d.trackedDays ?? 0;
  const points = d.historyPointCount ?? 0;
  const rate = d.avg90Price && d.currentPrice >= d.avg90Price
    ? 0
    : d.avg30Price && d.avg30Price > d.currentPrice
      ? Math.round(((d.avg30Price - d.currentPrice) / d.avg30Price) * 100)
      : Math.max(0, Math.round(d.discountVsAvg ?? 0));
  const enoughData = points >= 20 && days >= 14;
  const lowestLabel =
    `추적 ${Math.max(days, 1)}일 중 최저`;
  return buyVerdict(rate, d.isLowestEver, lowestLabel, enoughData);
}

/**
 * 베스트딜(국내몰 인기) 판정 — 이 상품은 '평소 시세 추적'이 아니라 제휴사 표기
 *   할인(정가/원가 대비)이라, '평균보다'라고 하면 거짓이 된다. 정직하게 표기.
 */
export function curatedVerdict(listDiscount: number): Verdict {
  const d = Math.round(listDiscount);
  const OK = "border-amber-300 bg-amber-50 text-amber-900";
  return {
    tier: "ok",
    icon: "🛒",
    title: "베스트딜 · 인기 세일",
    reason:
      d >= 1
        ? `정가/원가 대비 ${d}% 할인 · 평소 시세는 추적 중`
        : "국내몰에서 지금 잘 팔리는 상품",
    cls: OK,
  };
}
