import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import BreadcrumbLd from '@/components/BreadcrumbLd';
import GroceryChart from '@/components/GroceryChart';
import { BASKET_IDS, getBasketItem, monthly, yearSummary, type Change } from '@/lib/basketPrices';
import { withOg } from '@/lib/seo';

export const revalidate = 3600;
type Props = { params: Promise<{ item: string }> };
const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;
const date = (day: string) => `${Number(day.slice(4, 6))}월 ${Number(day.slice(6))}일`;
const known = (id: string) => (BASKET_IDS as readonly string[]).includes(id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { item: id } = await params;
  const found = known(id) ? await getBasketItem(id) : null;
  if (!found) return withOg({ title: '장바구니 물가', description: '장보기 품목의 전국 평균 소매 가격입니다.', alternates: { canonical: `/market-prices/${known(id) ? id : ''}` }, robots: { index: false, follow: true } });
  const { item } = found;
  return withOg({
    title: `${item.name} 가격: 오늘 ${item.unit} 시세와 1년 그래프`,
    description: `${item.name} ${item.unit} 전국 평균 소매 가격을 지난주·지난달·작년과 비교합니다. ${item.mart && item.market ? '대형마트와 전통시장 가격 차이, ' : ''}월별 평균과 1년 최저·최고 가격도 확인하세요.`,
    alternates: { canonical: `/market-prices/${id}` },
  });
}

function Row({ label, change }: { label: string; change: Change }) {
  if (!change) return <div className="flex justify-between gap-3 py-3"><dt>{label}</dt><dd className="text-gray-600">비교 자료 없음</dd></div>;
  const flat = Math.abs(change.percent) < 1, down = change.percent < 0;
  return <div className="flex justify-between gap-3 py-3"><dt>{label} <span className="text-sm text-gray-600">({date(change.day)})</span></dt>
    <dd className={`shrink-0 whitespace-nowrap text-right font-bold ${flat ? 'text-gray-800' : down ? 'text-blue-700' : 'text-red-700'}`}>{flat ? '비슷함' : `${down ? '▼' : '▲'} ${Math.abs(change.percent)}% (${won(Math.abs(change.difference))})`}</dd></div>;
}

export default async function GroceryItemPage({ params }: Props) {
  const { item: id } = await params;
  if (!known(id)) notFound();
  const found = await getBasketItem(id);
  if (!found) return <div className="mx-auto max-w-3xl space-y-4 py-6"><h1 className="text-2xl font-extrabold">장바구니 물가</h1><p role="status" className="rounded-xl border bg-gray-50 p-5">이 품목의 최신 조사 가격이 없습니다. <Link href="/market-prices" className="font-bold underline">다른 품목 보기</Link></p></div>;
  const { item, others, history } = found, year = yearSummary(history, item.price), months = monthly(history);
  const cheapest = months.length >= 10 ? months.reduce((a, b) => b.price < a.price ? b : a) : null;
  const gap = item.mart && item.market ? item.mart - item.market : 0;
  return <article className="mx-auto max-w-3xl space-y-5 py-6">
    <BreadcrumbLd items={[{ label: '장바구니 물가', href: '/market-prices' }, { label: item.name, href: `/market-prices/${id}` }]} />
    <Link href="/market-prices" className="inline-flex min-h-11 items-center text-sm font-bold text-red-700">← 장바구니 물가 전체</Link>
    <header>
      <h1 className="text-2xl font-extrabold sm:text-3xl">{item.name} 가격</h1>
      <p className="mt-2 text-3xl font-black">{won(item.price)} <span className="text-base font-medium text-gray-600">/ {item.unit}</span></p>
      <p className="mt-1 text-gray-700">{date(item.day)} 조사 · {item.byCity ? `전국 ${item.shops}개 지역` : `전국 소매점 ${item.shops}곳`} 평균</p>
      {year && <p className={`mt-3 rounded-xl p-4 font-bold ${year.level === 'low' ? 'bg-blue-50 text-blue-900' : year.level === 'high' ? 'bg-red-50 text-red-900' : 'bg-gray-100 text-gray-900'}`}>{year.level === 'low' ? '최근 1년 중 싼 편입니다.' : year.level === 'high' ? '최근 1년 중 비싼 편입니다.' : '최근 1년 중 보통 수준입니다.'} <span className="font-medium">1년 평균은 {won(year.average)}입니다.</span></p>}
    </header>
    <dl className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white px-4">
      <Row label="지난주보다" change={item.week} /><Row label="지난달보다" change={item.month} /><Row label="작년 이맘때보다" change={item.year} />
    </dl>
    {item.mart && item.market && <section className="rounded-2xl border border-gray-200 bg-white p-4"><h2 className="text-lg font-extrabold">마트와 시장, 어디가 쌀까</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 text-center"><p className="rounded-xl bg-gray-50 p-3">대형마트<b className="block text-xl">{won(item.mart)}</b></p><p className="rounded-xl bg-gray-50 p-3">전통시장<b className="block text-xl">{won(item.market)}</b></p></div>
      <p className="mt-3">{Math.abs(gap) / item.price < 0.02 ? '평균 가격이 거의 같습니다.' : `평균으로는 ${gap > 0 ? '전통시장이' : '대형마트가'} ${won(Math.abs(gap))} 쌉니다.`}</p></section>}
    {history.length >= 20 && <section className="rounded-2xl border border-gray-200 bg-white p-4"><h2 className="mb-2 text-lg font-extrabold">{item.name} 가격 그래프</h2><GroceryChart points={history} name={item.name} />
      {year && <p className="mt-3 text-sm leading-6 text-gray-700">가장 쌌던 날은 {year.low.day.slice(0, 4)}년 {date(year.low.day)}({won(year.low.price)}), 가장 비쌌던 날은 {year.high.day.slice(0, 4)}년 {date(year.high.day)}({won(year.high.price)})입니다.</p>}</section>}
    {months.length >= 3 && <section><h2 className="text-lg font-extrabold">월별 평균 가격</h2>{cheapest && <p className="mt-1 text-gray-700">최근 1년은 {Number(cheapest.month.slice(4))}월에 가장 쌌습니다.</p>}
      <table className="mt-2 w-full rounded-xl bg-white text-left"><thead><tr className="border-b border-gray-300"><th scope="col" className="p-3">월</th><th scope="col" className="p-3 text-right">평균 ({item.unit})</th></tr></thead><tbody>{[...months].reverse().map((row) => <tr key={row.month} className="border-b border-gray-100"><th scope="row" className="p-3 font-medium">{row.month.slice(0, 4)}년 {Number(row.month.slice(4))}월</th><td className="p-3 text-right font-bold">{won(row.price)}</td></tr>)}</tbody></table></section>}
    <nav aria-label="다른 품목"><h2 className="text-lg font-extrabold">다른 {item.group} 가격</h2><ul className="mt-2 flex flex-wrap gap-2">{others.map((other) => <li key={other.id}><Link prefetch={false} href={`/market-prices/${other.id}`} className="inline-flex min-h-11 items-center rounded-full border border-gray-300 bg-white px-4 text-sm font-bold">{other.name}</Link></li>)}</ul></nav>
    <p className="rounded-2xl bg-gray-50 p-4 text-sm leading-7 text-gray-700">한국농수산식품유통공사 소매가격 조사(공공데이터포털)를 평균한 값입니다. 기간 비교는 두 날짜에 모두 조사된 곳만 사용합니다. 철마다 조사하는 품종이 바뀌는 품목이 있고, 실제 매장 가격은 지역·등급·할인에 따라 다릅니다. <a href="https://www.data.go.kr/data/15156057/openapi.do" target="_blank" rel="noopener noreferrer" className="font-semibold text-red-700 underline">공식 자료 출처 ↗</a></p>
  </article>;
}
