import test from "node:test";
import assert from "node:assert/strict";
import { trackedGroups } from "./trackedIndex.ts";

const now = Date.parse("2027-01-02T00:00:00Z");
const entry = (over = {}) => ({
  title: "상품", platform: "cps", mallName: null, imageUrl: "", categorySlug: "living", categoryName: "생활/주방", hasActiveDeal: false,
  current: 1000, firstCheckedAt: "2026-10-01T00:00:00Z", lastCheckedAt: "2027-01-01T00:00:00Z", points: 60, observedDays: 30, ...over,
});
const index = (products: Record<string, ReturnType<typeof entry>>) => ({ version: 1, generatedAt: "", products, knownIds: [] });

test("기록이 짧거나 오래된 상품, 가격이 없는 상품은 목록에서 뺀다", () => {
  const groups = trackedGroups(index({
    1: entry(), 2: entry({ observedDays: 13 }), 3: entry({ lastCheckedAt: "2026-12-01T00:00:00Z" }),
    4: entry({ current: null }), 5: entry({ firstCheckedAt: "2026-12-25T00:00:00Z" }),
  }), now);
  assert.deepEqual(groups.flatMap((g) => g.items.map((i) => i.id)), [1]);
});

test("분야별로 묶고 상품이 많은 분야, 오래 기록한 상품부터 보여 준다", () => {
  const groups = trackedGroups(index({
    1: entry({ categorySlug: "food", categoryName: "식품" }), 2: entry(), 3: entry({ firstCheckedAt: "2026-09-01T00:00:00Z" }),
  }), now);
  assert.deepEqual(groups.map((g) => [g.name, g.items.map((i) => i.id)]), [["생활/주방", [3, 2]], ["식품", [1]]]);
});

test("사본을 읽지 못하면 빈 목록이다", () => assert.deepEqual(trackedGroups(null, now), []));
