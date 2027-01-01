import assert from "node:assert/strict";
import test from "node:test";
import { purchaseSummary } from "./purchaseSummary.ts";

const base = { min90: 6594, minAll: 2198, max90: 11000, avg30: 9232, avg90: 9300, trackedDays: 128, observedDays: 84, points: 119, percentile: 1, enoughData: true, lowestLabel: "90일 최저가" };
const headline = (current: number, over: object = {}) => purchaseSummary({ current, stats: { ...base, current, ...over } as never, platform: "x", shippingFee: null, lastCheckedAt: "2027-01-02T00:00:00Z", fresh: true }).headline;

test("a 90-day low is not called the all-time low when it was cheaper before", () => {
  assert.match(headline(6594), /최근 90일 중.*2,198원/);
  assert.match(headline(6594, { minAll: 6594 }), /추적 기간 중 가장 낮은/);
});
test("a price next to the record low is not described as expensive", () => {
  assert.match(headline(13013, { min90: 12844, minAll: 12844, max90: 15000, avg30: 13013, avg90: 13200 }), /최저가와 169원 차이/);
});
test("a price equal to its average is neither high nor promised an alert", () => {
  const text = headline(13900, { min90: 12900, minAll: 12900, max90: 15000, avg30: 13900, avg90: 13900 });
  assert.match(text, /비슷합니다/);
  assert.doesNotMatch(text, /알림/);
});
