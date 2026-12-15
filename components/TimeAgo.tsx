'use client';

import { useEffect, useState } from 'react';
import { timeAgo } from '@/lib/format';

// Stored pages keep the build-time text, so the age is recomputed in the browser.
export default function TimeAgo({ iso }: { iso: string }) {
  const [text, setText] = useState(() => timeAgo(iso));
  useEffect(() => {
    const update = () => setText(timeAgo(iso));
    update();
    const timer = window.setInterval(update, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [iso]);
  return <span suppressHydrationWarning>{text}</span>;
}
