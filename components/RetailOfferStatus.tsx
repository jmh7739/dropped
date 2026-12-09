'use client';

import { useEffect, useState } from 'react';
import { offerStatus, offerStatusLabel, offerStatusNotice, type RetailOffer } from '@/lib/retail';

type StatusInput = Pick<RetailOffer, 'startDate' | 'endDate' | 'lastSeenAt'>;

// Store-deal pages are served as static HTML between rebuilds, so the
// "checked within 48 hours" state is recomputed in the viewer's browser.
export default function RetailOfferStatus({ offer, initial, part }: { offer: StatusInput; initial: ReturnType<typeof offerStatus>; part: 'badge' | 'notice' }) {
  const [state, setState] = useState(initial);
  useEffect(() => {
    const update = () => setState(offerStatus(offer as RetailOffer));
    update();
    const timer = window.setInterval(update, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [offer.startDate, offer.endDate, offer.lastSeenAt]);
  if (part === 'badge') return <span data-offer-status={state} className="text-sm font-bold text-gray-600">{offerStatusLabel(state)}</span>;
  const notice = offerStatusNotice(state);
  return notice ? <p data-offer-status-notice={state} className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">{notice}</p> : null;
}
