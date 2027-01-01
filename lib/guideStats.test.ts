import assert from "node:assert/strict";
import test from "node:test";
import { guideStats } from "./guideStats.ts";
import type { Deal } from "./types";

const deal = (i: number) => ({ id: i, productId: i, title: `상품 ${i}`, status: "active", isPriceError: false, platform: i % 2 ? "aliexpress" : "cps", currentPrice: 1000 * (i + 1), shippingFee: [0, 3000, null][i % 3], min90Price: 1000, trackedDays: i * 8, categoryName: "생활", unitPrice: null }) as unknown as Deal;
const deals = Array.from({ length: 15 }, (_, i) => deal(i));

test("배송비 표는 공개 상품 수와 합이 같다", () => {
  const stats = guideStats("shipping-total-cost", [...deals, { ...deal(99), status: "ended" } as Deal])!;
  assert.equal(stats.rows.reduce((n, r) => n + Number.parseInt(r[1]), 0), 15);
  assert.match(stats.reading, /상품 1’/);
});
test("표본이 적으면 표를 만들지 않는다", () => assert.equal(guideStats("drop-score", deals.slice(0, 3)), null));
test("여행 계산 예시의 합계가 맞는다", () => {
  const num = (s: string) => Number(s.replace(/[^\d]/g, "")) || 0;
  const activities = guideStats("travel-activities", [])!.rows;
  for (const col of [1, 2]) assert.equal(activities.slice(0, -1).reduce((n, r) => n + num(r[col]), 0), num(activities.at(-1)![col]));
  const flight = guideStats("flight-fare-compare", [])!.rows;
  for (const col of [1, 2]) assert.equal(flight.slice(0, -1).reduce((n, r) => n + num(r[col]), 0), num(flight.at(-1)![col]));
});
