import type { Deal } from "./types";
import { formatWon } from "./format.ts";

export type GuideStats = { title: string; note: string; head: string[]; rows: string[][]; reading: string };

const median = (values: number[]) => {
  const list = [...values].sort((a, b) => a - b);
  return list.length ? list[Math.floor((list.length - 1) / 2)] : 0;
};
const short = (title: string) => (title.length > 34 ? `${title.slice(0, 33)}…` : title);

/** 여행 가이드는 딜 기록이 없어, 조건을 적은 계산 예시만 둔다. */
const TRAVEL: Record<string, GuideStats> = {
  "travel-stay": { title: "1박 표시가와 실제 결제액 계산 예시", note: "이해를 돕기 위한 가정입니다. 실제 세금·봉사료와 환율은 예약 화면에서 확인하세요.", head: ["항목", "A 숙소", "B 숙소"], rows: [["검색 화면 1박 요금", formatWon(90000), formatWon(98000)], ["3박 객실료", formatWon(270000), formatWon(294000)], ["세금·봉사료", formatWon(40500), "포함"], ["조식 2인 × 3일", formatWon(90000), "포함"], ["최종 금액", formatWon(400500), formatWon(294000)]], reading: `1박 요금은 A가 8,000원 싸지만 최종 금액은 B가 ${formatWon(106500)} 낮습니다. 검색 결과는 ‘세금 포함 총액’으로 바꾸고, 조식과 취소 조건이 같은 상품끼리 비교하세요.` },
  "travel-activities": { title: "입장권·투어 총액 계산 예시", note: "이해를 돕기 위한 가정입니다. 성인 2명과 어린이 1명이 이용하는 경우입니다.", head: ["항목", "현장 구매", "패키지"], rows: [["성인 2명", formatWon(60000), formatWon(78000)], ["어린이 1명", formatWon(20000), formatWon(39000)], ["왕복 셔틀", formatWon(30000), "포함"], ["최종 금액", formatWon(110000), formatWon(117000)]], reading: `패키지가 ${formatWon(7000)} 비싸지만 셔틀 시간이 맞으면 이동이 편합니다. 셔틀을 쓰지 않을 사람이라면 현장 구매가 낫습니다. 어린이 요금이 성인과 같은 패키지가 있으니 인원별 금액을 따로 더하세요.` },
  "flight-fare-compare": { title: "수하물까지 더한 항공권 비교 예시", note: "이해를 돕기 위한 가정입니다. 1명이 왕복하며 위탁 수하물 15kg이 필요한 경우입니다.", head: ["항목", "저비용 운임", "일반 운임"], rows: [["검색 화면 왕복 운임", formatWon(180000), formatWon(230000)], ["위탁 수하물 왕복", formatWon(70000), "포함"], ["좌석 지정 왕복", formatWon(20000), "포함"], ["최종 금액", formatWon(270000), formatWon(230000)]], reading: `표시 운임은 ${formatWon(50000)} 싸지만 수하물과 좌석을 더하면 ${formatWon(40000)} 비싸집니다. 짐이 없다면 결과가 반대가 되므로 내 짐 기준으로 더해 보세요.` },
};

const SHIPPING = ["shipping-total-cost", "coupons-options", "cashback-conditions"];
const OVERSEAS = ["cross-border-cost", "overseas-import-total"];
const TARGET = ["saved-price-alerts", "price-alert-recheck", "price-drop-buy-or-wait", "true-lowest-price"];
const SPREAD = ["variant-price-history", "refurbished-product-check", "electronics-model-check", "fashion-size-return"];
const HISTORY = ["drop-score", "short-history", "domestic-price-observation", "price-history-gaps", "price-collection-gap"];

/** 공개 중인 딜 기록을 직접 센 표. 표본이 적으면 보여 주지 않는다. */
export function guideStats(slug: string, deals: Deal[]): GuideStats | null {
  if (TRAVEL[slug]) return TRAVEL[slug];
  const active = deals.filter((d) => d.status === "active" && !d.isPriceError && d.currentPrice > 0);
  if (active.length < 12) return null;
  const pct = (n: number) => `${Math.round((n / active.length) * 100)}%`;
  const row = (label: string, list: Deal[]) => [label, `${list.length}개`, pct(list.length), list.length ? formatWon(median(list.map((d) => d.currentPrice))) : "—"];
  const head = ["구분", "상품 수", "비율", "가운데 가격"];
  const base = `지금 Dropped에 공개 중인 상품 ${active.length}개를 직접 센 결과입니다.`;

  if (SHIPPING.includes(slug)) {
    const free = active.filter((d) => d.shippingFee === 0), paid = active.filter((d) => (d.shippingFee ?? 0) > 0), unknown = active.filter((d) => d.shippingFee == null);
    const worst = [...paid].sort((a, b) => b.shippingFee! / b.currentPrice - a.shippingFee! / a.currentPrice)[0];
    return { title: "공개 중인 상품의 배송비 표시", note: base, head, rows: [row("무료배송으로 확인", free), row("배송비가 따로 있음", paid), row("배송비를 확인하지 못함", unknown)], reading: worst ? `배송비 비중이 가장 큰 상품은 ‘${short(worst.title)}’입니다. 상품값 ${formatWon(worst.currentPrice)}에 배송비 ${formatWon(worst.shippingFee!)}를 더하면 ${formatWon(worst.currentPrice + worst.shippingFee!)}이 됩니다. 할인율보다 이 합계를 먼저 보세요.` : "배송비가 확인되지 않은 상품은 장바구니에서 합계를 본 뒤 비교하세요. 할인율은 대부분 상품값만으로 계산됩니다." };
  }
  if (OVERSEAS.includes(slug)) {
    const overseas = active.filter((d) => d.platform === "aliexpress"), domestic = active.filter((d) => d.platform !== "aliexpress");
    return { title: "해외·국내 상품의 가격대 비교", note: base, head, rows: [row("해외 판매처", overseas), row("국내 판매처", domestic)], reading: "가운데 가격이 낮다고 해외 상품이 더 싸다는 뜻은 아닙니다. 상품 종류가 다르기 때문입니다. 같은 모델끼리 놓고 배송비, 관세·부가세, 반품 비용을 더한 금액으로 비교하세요." };
  }
  if (slug === "food-unit-price") {
    const items = active.filter((d) => d.unitPrice).slice(0, 6);
    return items.length < 2 ? null : { title: "공개 중인 상품의 단위가격", note: "판매처가 단위가격을 표시한 상품만 담았습니다.", head: ["상품", "판매가", "단위가격"], rows: items.map((d) => [short(d.title), formatWon(d.currentPrice), d.unitPrice!]), reading: "판매가 순서와 단위가격 순서가 다를 수 있습니다. 같은 종류라면 단위가격으로 비교하고, 다 먹지 못할 양이라면 판매가로 비교하세요." };
  }
  if (TARGET.includes(slug)) {
    const known = active.filter((d) => d.min90Price && d.min90Price > 0);
    if (known.length < 12) return null;
    const gap = (d: Deal) => ((d.currentPrice - d.min90Price!) / d.min90Price!) * 100;
    return { title: "지금 가격은 최근 90일 최저가와 얼마나 차이 날까", note: `90일 최저가 기록이 있는 상품 ${known.length}개를 비교했습니다.`, head, rows: [row("최저가와 같음", known.filter((d) => gap(d) <= 0.5)), row("최저가보다 0.5~10% 비쌈", known.filter((d) => gap(d) > 0.5 && gap(d) <= 10)), row("최저가보다 10% 넘게 비쌈", known.filter((d) => gap(d) > 10))], reading: "최저가와 차이가 10%를 넘는 상품은 급하지 않다면 목표가를 걸어 두고 기다려 볼 만합니다. 목표가는 90일 최저가 그대로보다 2~3% 위로 잡아야 짧은 할인을 놓치지 않습니다." };
  }
  if (SPREAD.includes(slug)) {
    const groups = new Map<string, Deal[]>();
    for (const d of active) groups.set(d.categoryName, [...(groups.get(d.categoryName) ?? []), d]);
    const rows = [...groups].filter(([, list]) => list.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 7).map(([name, list]) => { const prices = list.map((d) => d.currentPrice); return [name, `${list.length}개`, formatWon(Math.min(...prices)), formatWon(median(prices)), formatWon(Math.max(...prices))]; });
    return rows.length ? { title: "분류별 가격 범위", note: base, head: ["분류", "상품 수", "최저", "가운데", "최고"], rows, reading: "같은 분류 안에서도 최저와 최고의 차이가 큽니다. 검색 결과의 ‘최저가’가 다른 용량·색상·구성일 수 있으니 모델명과 옵션을 맞춘 뒤에 가격을 비교하세요." } : null;
  }
  if (HISTORY.includes(slug)) {
    const days = (d: Deal) => d.trackedDays ?? 0;
    return { title: "공개 중인 상품의 추적 기간", note: base, head, rows: [row("14일 미만", active.filter((d) => days(d) < 14)), row("14~29일", active.filter((d) => days(d) >= 14 && days(d) < 30)), row("30~89일", active.filter((d) => days(d) >= 30 && days(d) < 90)), row("90일 이상", active.filter((d) => days(d) >= 90))], reading: "추적 기간이 30일이 안 되는 상품의 ‘최저가’는 그 기간 안의 최저가일 뿐입니다. 명절이나 대형 할인 행사를 한 번도 지나지 않은 기록이라면 판단을 미루는 편이 안전합니다." };
  }
  return null;
}
