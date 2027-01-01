export type Change = { day: string; percent: number; difference: number; shops: number } | null;
export type BasketItem = { id: string; name: string; group: string; unit: string; day: string; price: number; shops: number; byCity: boolean; mart: number | null; market: number | null; week: Change; month: Change; year: Change };
export type Basket = { checkedAt: string; items: BasketItem[] };
export type Span = 'week' | 'month' | 'year';

const FEED = 'https://raw.githubusercontent.com/jmh7739/dropped/main/marketbot-data/basket-prices.json';
const won = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Keeps items surveyed within the last ten days; older ones are left out, never shown as today's price. */
export function readBasket(root: unknown, now = Date.now()): Basket | null {
  const data = root as Partial<Basket> | null, checked = Date.parse(data?.checkedAt ?? '');
  if (!data || !Number.isFinite(checked) || checked > now + 60_000 || now - checked > 8 * 86_400_000 || !Array.isArray(data.items)) return null;
  const items = data.items.filter((item) => item && item.id && item.name && item.unit && won(item.price) && /^20\d{6}$/.test(item.day)
    && now - Date.parse(`${item.day.slice(0, 4)}-${item.day.slice(4, 6)}-${item.day.slice(6)}T00:00:00+09:00`) < 10 * 86_400_000);
  return items.length ? { checkedAt: data.checkedAt!, items } : null;
}

export async function getBasket(): Promise<Basket | null> {
  try {
    const response = await fetch(FEED, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
    return response.ok ? readBasket(await response.json()) : null;
  } catch { return null; }
}

/** Biggest falls first for `down`, biggest rises first for `up`; moves under 3% are not news. */
export function movers(items: BasketItem[], span: Span, direction: 'down' | 'up', limit = 5) {
  const sign = direction === 'down' ? -1 : 1;
  return items.filter((item) => item[span] && item[span]!.percent * sign >= 3).sort((a, b) => (b[span]!.percent - a[span]!.percent) * sign).slice(0, limit);
}

/** Totals for picked items. Mart and market are compared only over items that have both prices. */
export function basketTotal(items: BasketItem[], counts: Record<string, number>) {
  const picked = items.filter((item) => counts[item.id] > 0), both = picked.filter((item) => item.mart && item.market);
  const sum = (rows: BasketItem[], price: (item: BasketItem) => number) => rows.reduce((total, item) => total + price(item) * counts[item.id], 0);
  return { kinds: picked.length, total: sum(picked, (item) => item.price), compared: both.length, mart: sum(both, (item) => item.mart!), market: sum(both, (item) => item.market!) };
}

/** Every item the collector asks for; each has its own page and sitemap entry. */
export const BASKET_IDS = ['rice', 'potato', 'cabbage', 'radish', 'carrot', 'onion', 'green-onion', 'garlic', 'round-cabbage', 'spinach', 'lettuce', 'cucumber', 'zucchini', 'chili', 'paprika', 'king-oyster', 'apple', 'pear', 'mandarin', 'banana', 'shine-muscat', 'strawberry', 'tomato', 'pork-belly', 'pork-neck', 'beef-sirloin', 'beef-import', 'chicken', 'egg', 'milk', 'mackerel', 'hairtail', 'squid', 'shrimp', 'anchovy', 'laver'] as const;
export type Point = { day: string; price: number };

/** Stored daily averages for one item over the last year, oldest first. */
export function readHistory(root: unknown, id: string, now = Date.now()): Point[] {
  const points = (root as { history?: Record<string, Record<string, number>> } | null)?.history?.[id];
  if (!points || typeof points !== 'object') return [];
  const from = new Date(now + 9 * 3600_000 - 366 * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
  return Object.entries(points).filter(([day, price]) => /^20\d{6}$/.test(day) && day >= from && won(price)).map(([day, price]) => ({ day, price })).sort((a, b) => a.day.localeCompare(b.day));
}

export async function getBasketItem(id: string): Promise<{ item: BasketItem; others: BasketItem[]; history: Point[] } | null> {
  try {
    const response = await fetch(FEED, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
    if (!response.ok) return null;
    const root = await response.json(), basket = readBasket(root), item = basket?.items.find((row) => row.id === id);
    return item ? { item, others: basket!.items.filter((row) => row.group === item.group && row.id !== id), history: readHistory(root, id) } : null;
  } catch { return null; }
}

/** Where today's price stands within the stored year. Needs about half a year of survey days to say anything. */
export function yearSummary(history: Point[], price: number) {
  if (history.length < 100) return null;
  const prices = history.map((point) => point.price), low = history.reduce((a, b) => b.price < a.price ? b : a), high = history.reduce((a, b) => b.price > a.price ? b : a);
  const cheaper = prices.filter((value) => value < price).length / prices.length;
  return { low, high, average: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length), level: cheaper < 0.25 ? 'low' as const : cheaper > 0.75 ? 'high' as const : 'middle' as const };
}

/** Monthly averages; months with fewer than five survey days are left out. */
export function monthly(history: Point[]) {
  const months = new Map<string, number[]>();
  for (const point of history) months.set(point.day.slice(0, 6), [...months.get(point.day.slice(0, 6)) ?? [], point.price]);
  return [...months].filter(([, prices]) => prices.length >= 5).map(([month, prices]) => ({ month, price: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) }));
}
