import BreadcrumbLd from "@/components/BreadcrumbLd";
import { withOg } from "@/lib/seo";
import type { Metadata } from 'next';
import GroceryPrices from '@/components/GroceryPrices';
import { getBasket } from '@/lib/basketPrices';

export const revalidate = 3600;

export const metadata: Metadata = withOg({
  title: '오늘 장바구니 물가: 배추·계란·삼겹살 가격, 마트와 시장 비교',
  description: '쌀, 배추, 사과, 계란, 삼겹살, 고등어 등 장보기 품목의 전국 평균 소매 가격을 지난주·지난달·작년과 비교하고, 대형마트와 전통시장 중 어디가 싼지 계산합니다.',
  alternates: { canonical: '/market-prices' },
});

export default async function MarketPricesPage() {
  const basket = await getBasket();
  const surveyed = basket?.items.map((item) => item.day).sort().at(-1);
  return <div className="mx-auto max-w-4xl space-y-5 py-6"><BreadcrumbLd items={[{ label: "장바구니 물가", href: "/market-prices" }]} />
    <div>
      <h1 className="text-2xl font-extrabold sm:text-3xl">오늘 장바구니 물가</h1>
      <p className="mt-2 leading-7 text-gray-700">{surveyed ? `${Number(surveyed.slice(4, 6))}월 ${Number(surveyed.slice(6))}일 전국 소매점 조사 가격입니다. ` : ''}무엇이 싸졌는지, 마트와 시장 중 어디가 싼지 보고 장 보세요.</p>
    </div>
    {basket ? <GroceryPrices items={basket.items} /> : <p role="status" className="rounded-xl border bg-gray-50 p-5">최신 조사 가격을 아직 받지 못했습니다. 잠시 뒤 다시 확인해 주세요.</p>}
    <section className="rounded-2xl bg-gray-50 p-4 text-sm leading-7 text-gray-700">
      <h2 className="font-extrabold text-gray-900">가격은 이렇게 계산합니다</h2>
      <p>한국농수산식품유통공사가 전국 소매점에서 조사한 가격의 평균입니다. 지난주·지난달·작년 비교는 두 날짜에 모두 조사된 곳만 골라 계산합니다. 축산물은 조사 자료에 지역만 있어 마트와 시장으로 나누지 않습니다. 주말과 공휴일에는 조사가 없어 직전 조사일 가격을 보여줍니다. 실제 매장 가격은 지역, 등급, 할인 행사에 따라 다릅니다.</p>
      <a href="https://www.data.go.kr/data/15156057/openapi.do" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-red-700 underline">공식 자료 출처 ↗</a>
    </section>
  </div>;
}
