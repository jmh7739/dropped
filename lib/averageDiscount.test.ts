import assert from "node:assert/strict";
import test from "node:test";
import { averageDiscount, dealVerdict } from "./priceReport.ts";

test("a price above the 90-day average is not called a drop, even after a short spike", () => {
  assert.equal(averageDiscount({ current: 19_150, avg30: 26_200, avg90: 18_545 }), 0);
});
test("a price below both averages keeps its 30-day discount", () => {
  assert.equal(averageDiscount({ current: 8_000, avg30: 10_000, avg90: 9_500 }), 20);
  assert.equal(averageDiscount({ current: 10_000, avg30: 10_000, avg90: null }), 0);
  assert.equal(averageDiscount({ current: 9_000, avg30: null, avg90: null }), 0);
});
test("cards use the same rule as the product page", () => {
  const card = { discountVsAvg: 27, avg30Price: 26_200, currentPrice: 19_150, isLowestEver: false, trackedDays: 127, historyPointCount: 76 };
  assert.equal(dealVerdict({ ...card, avg90Price: 18_545 }).tier, "wait");
  assert.equal(dealVerdict({ ...card, avg90Price: 25_000 }).tier, "buy");
});
