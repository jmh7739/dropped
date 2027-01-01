import type { SnapshotIndex, SnapshotIndexEntry } from "./priceSnapshot";

const DAY = 86400000;

/** 가격 이력이 충분하고 최근 2주 안에 확인된 상품만. /price/[id]의 색인 기준(isPricePageIndexable)과 같다. */
export function isListable(entry: SnapshotIndexEntry, now = Date.now()): boolean {
  const last = Date.parse(entry.lastCheckedAt ?? "");
  const first = Date.parse(entry.firstCheckedAt ?? "");
  const observedDays = entry.observedDays ?? Math.ceil(entry.points / 2);
  return entry.current != null && observedDays >= 14 && last - first >= 14 * DAY && last <= now && now - last <= 14 * DAY;
}

export type TrackedItem = { id: number; title: string; price: number; days: number; lastCheckedAt: string };
export type TrackedGroup = { slug: string; name: string; items: TrackedItem[] };

/** 분야별 상품 목록. 상품 상세 페이지로 가는 일반 링크를 한곳에 모으는 데 쓴다. */
export function trackedGroups(index: SnapshotIndex | null, now = Date.now()): TrackedGroup[] {
  const groups = new Map<string, TrackedGroup>();
  for (const [id, entry] of Object.entries(index?.products ?? {})) {
    if (!isListable(entry, now)) continue;
    const slug = entry.categorySlug || "etc";
    const group = groups.get(slug) ?? { slug, name: entry.categoryName || "기타", items: [] };
    group.items.push({
      id: Number(id), title: entry.title, price: entry.current!, lastCheckedAt: entry.lastCheckedAt!,
      days: Math.floor((Date.parse(entry.lastCheckedAt!) - Date.parse(entry.firstCheckedAt!)) / DAY),
    });
    groups.set(slug, group);
  }
  for (const group of groups.values()) group.items.sort((a, b) => b.days - a.days || a.id - b.id);
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name, "ko"));
}
