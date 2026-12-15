'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { isFreshPriceObservation } from '@/lib/priceReport';

// A price page stored while its price was recent must still warn once the
// last check is older than 48 hours.
export default function StalePriceNotice({ lastCheckedAt, initialStale, children }: { lastCheckedAt: string | null; initialStale: boolean; children?: ReactNode }) {
  const [stale, setStale] = useState(initialStale);
  useEffect(() => {
    const update = () => setStale(!isFreshPriceObservation(lastCheckedAt));
    update();
    const timer = window.setInterval(update, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [lastCheckedAt]);
  if (!stale) return <>{children}</>;
  return <div className="mt-3 rounded-lg border border-gray-300 bg-gray-100 px-3 py-2 text-sm font-medium text-gray-800">마지막 가격 확인이 48시간을 넘었습니다. 아래 가격은 이력이며 현재 판매가와 구매 판정은 판매 페이지에서 다시 확인해 주세요.</div>;
}
