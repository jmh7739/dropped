import Link from 'next/link';
import { getBasket, movers } from '@/lib/basketPrices';

/** Home summary of grocery prices. Shows nothing when the official survey is not current. */
export default async function GroceryHighlights() {
  const basket = await getBasket();
  const rows = basket ? [...movers(basket.items, 'week', 'down', 3), ...movers(basket.items, 'week', 'up', 3)] : [];
  if (!rows.length) return null;
  return <section aria-labelledby="grocery-title" className="mb-6 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="grocery-title" className="text-lg font-extrabold text-gray-950">이번 주 장보기 물가</h2><Link href="/market-prices" className="inline-flex min-h-11 items-center text-sm font-bold text-brand">{basket!.items.length}개 품목 보기 →</Link></div>
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">{rows.map((item) => { const down = item.week!.percent < 0; return <li key={item.id} className={`rounded-xl p-3 ${down ? 'bg-blue-50' : 'bg-red-50'}`}><span className="block text-sm font-bold text-gray-900">{item.name}</span><b className={`text-lg ${down ? 'text-blue-700' : 'text-red-700'}`}>{down ? '▼' : '▲'} {Math.abs(item.week!.percent)}%</b><span className="block text-sm text-gray-700">{item.price.toLocaleString('ko-KR')}원/{item.unit}</span></li>; })}</ul>
    <p className="mt-2 text-sm text-gray-700">지난주 대비 · 한국농수산식품유통공사 소매 조사</p>
  </section>;
}
