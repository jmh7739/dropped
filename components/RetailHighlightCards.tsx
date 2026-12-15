'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { bundlePrice, checkedDate, money, periodText, retailer, visibleHighlights, type RetailOffer } from '@/lib/retail';

// The homepage is stored HTML between rebuilds, so offers that were not
// re-checked within 48 hours (or have ended) are removed in the viewer's browser.
export default function RetailHighlightCards({ offers }: { offers: Omit<RetailOffer, 'history'>[] }) {
  const [shown, setShown] = useState(offers);
  useEffect(() => {
    const update = () => setShown(visibleHighlights(offers as RetailOffer[]));
    update();
    const timer = window.setInterval(update, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [offers]);
  if (!shown.length) return <p className="mt-3 text-sm">최근 48시간 안에 확인한 행사 가격이 없어 목록을 비워 두었습니다. <Link href="/store-deals" className="underline">브랜드별 확인 범위와 이전 기록 보기</Link></p>;
  return <div className="mt-4 grid gap-3 sm:grid-cols-3">{shown.map(o => { const p = bundlePrice(o)!; return <Link key={o.id} href={'/store-deals/' + o.id} className="rounded-xl border bg-white p-4"><span className="text-sm font-bold text-red-700">{retailer(o.retailer).name} · {o.promotion}</span><h3 className="mt-2 font-bold">{o.name}</h3><p className="mt-2 text-lg font-black">{money(p.total)} <span className="text-sm font-normal">총 {p.quantity}개 기준</span></p><p className="text-sm text-gray-600">상품 1개당 {money(p.each)} · {periodText(o as RetailOffer)}</p><p className="mt-2 text-sm text-gray-500">{o.scope} · 확인 {checkedDate(o.lastSeenAt)}</p></Link>; })}</div>;
}
