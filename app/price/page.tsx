import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumb from "@/components/Breadcrumb";
import { withOg } from "@/lib/seo";
import { formatWon, observedAtLabel } from "@/lib/format";
import { productDisplayTitle } from "@/lib/productTitle";
import { getSnapshotIndex } from "@/lib/priceSnapshot";
import { trackedGroups } from "@/lib/trackedIndex";

export const revalidate = 3600;

const load = async () => trackedGroups(await getSnapshotIndex());

export async function generateMetadata(): Promise<Metadata> {
  const total = (await load()).reduce((sum, group) => sum + group.items.length, 0);
  return withOg({
    title: "가격 그래프가 있는 상품 전체 목록",
    description: "2주 넘게 가격을 기록한 상품을 생활·가전·패션·식품 등 분야별로 모았습니다. 상품을 누르면 가격 그래프와 평균·최저가를 볼 수 있습니다.",
    alternates: { canonical: "/price" },
    robots: { index: total > 0, follow: true },
  });
}

export default async function PriceIndexPage() {
  const groups = await load();
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const latest = groups.flatMap((group) => group.items.map((item) => item.lastCheckedAt)).sort().at(-1);
  return <div>
    <Breadcrumb items={[{ label: "홈", href: "/" }, { label: "가격 기록 상품" }]} />
    <header className="mb-6 mt-4">
      <h1 className="text-2xl font-black text-gray-950">가격 그래프가 있는 상품</h1>
      <p className="mt-2 max-w-3xl text-base leading-7 text-gray-700">{total > 0
        ? `2주 넘게 가격을 기록한 상품 ${total.toLocaleString("ko-KR")}개입니다. 상품을 누르면 가격 그래프와 평균·최저가를 보고 지금 살 만한지 비교할 수 있습니다.`
        : "상품 목록을 잠시 불러오지 못했습니다. 아래에서 최근 확인한 상품을 먼저 찾아보세요."}</p>
      {latest && <p className="mt-1 text-sm text-gray-600">{observedAtLabel(latest)} · 실시간 판매가가 아닙니다</p>}
      <p className="mt-3"><Link href="/tracking" className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold">상품명으로 검색하기</Link></p>
    </header>
    {groups.length > 1 && <nav aria-label="분야 바로가기" className="mb-8"><ul className="flex flex-wrap gap-2">
      {groups.map((group) => <li key={group.slug}><a href={`#${group.slug}`} className="inline-flex min-h-11 items-center rounded-full border border-gray-200 bg-white px-4 text-sm font-bold text-gray-800">{group.name} {group.items.length}</a></li>)}
    </ul></nav>}
    {groups.map((group) => <section key={group.slug} id={group.slug} aria-labelledby={`${group.slug}-title`} className="mb-10 scroll-mt-28">
      <h2 id={`${group.slug}-title`} className="text-lg font-extrabold text-gray-950">{group.name}</h2>
      <ul className="mt-3 grid gap-x-6 rounded-2xl border border-gray-200 bg-white px-4 md:grid-cols-2">
        {group.items.map((item) => <li key={item.id} className="border-b border-gray-100 last:border-b-0">
          <Link prefetch={false} href={`/price/${item.id}`} className="flex min-h-14 items-center justify-between gap-4 py-3 hover:underline">
            <span className="line-clamp-2 text-[15px] leading-6 text-gray-900">{productDisplayTitle(item.title, 60)}</span>
            <span className="shrink-0 text-right"><strong className="block text-[15px] text-gray-950">{formatWon(item.price)}</strong><span className="text-xs text-gray-600">{item.days}일 기록</span></span>
          </Link>
        </li>)}
      </ul>
    </section>)}
  </div>;
}
