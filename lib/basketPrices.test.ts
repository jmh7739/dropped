import assert from 'node:assert/strict';
import test from 'node:test';
import { basketTotal, monthly, movers, readBasket, readHistory, yearSummary, type BasketItem } from './basketPrices.ts';

const change = (percent: number) => ({ day: '20261224', percent, difference: 1, shops: 5 });
const item = (id: string, over: Partial<BasketItem> = {}): BasketItem => ({ id, name: id, group: '과일', unit: '1개', day: '20261231', price: 1000, shops: 10, byCity: false, mart: 900, market: 1100, week: null, month: null, year: null, ...over });
const now = Date.parse('2027-01-02T00:00:00+09:00');

test('old surveys are never shown as current prices', () => {
  const basket = readBasket({ checkedAt: '2027-01-01T20:00:00+09:00', items: [item('a'), item('old', { day: '20261001' }), item('bad', { price: 0 })] }, now);
  assert.deepEqual(basket?.items.map((row) => row.id), ['a']);
  assert.equal(readBasket({ checkedAt: '2026-12-20T00:00:00+09:00', items: [item('a')] }, now), null);
  assert.equal(readBasket(null, now), null);
});
test('movers ignore small and missing changes', () => {
  const rows = [item('a', { week: change(-20) }), item('b', { week: change(-5) }), item('c', { week: change(-1) }), item('d', { week: change(9) }), item('e')];
  assert.deepEqual(movers(rows, 'week', 'down').map((row) => row.id), ['a', 'b']);
  assert.deepEqual(movers(rows, 'week', 'up').map((row) => row.id), ['d']);
});
test('mart and market totals use the same items', () => {
  const total = basketTotal([item('a'), item('meat', { price: 5000, mart: null, market: null })], { a: 2, meat: 1 });
  assert.deepEqual(total, { kinds: 2, total: 7000, compared: 1, mart: 1800, market: 2200 });
});
test('history keeps one valid year and places today inside it', () => {
  const days: Record<string, number> = { '20250101': 1, '20261230': 0 };
  for (let i = 0; i < 200; i += 1) days[new Date(Date.UTC(2026, 5, 1) + i * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '')] = 1000 + i;
  const history = readHistory({ history: { a: days } }, 'a', now);
  assert.equal(history.length, 200);
  assert.equal(yearSummary(history, 1010)?.level, 'low');
  assert.equal(yearSummary(history, 1190)?.level, 'high');
  assert.equal(yearSummary(history.slice(0, 50), 1000), null);
  assert.deepEqual(monthly(history)[0], { month: '202606', price: 1015 });
  assert.deepEqual(readHistory(null, 'a', now), []);
});
