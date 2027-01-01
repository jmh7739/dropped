"use client";
import { useEffect, useState } from "react";

export type VisitItem = { id: string; label: string; href: string };

/** Lists items that were not on the page at the previous visit. Seen ids stay in this browser. */
export default function NewSinceVisit({ storageKey, items, noun }: { storageKey: string; items: VisitItem[]; noun: string }) {
  const [fresh, setFresh] = useState<VisitItem[]>([]);
  useEffect(() => {
    if (!items.length) return;
    let next: VisitItem[] = [];
    try {
      const raw = localStorage.getItem(storageKey);
      const seen: unknown = raw ? JSON.parse(raw) : null;
      if (Array.isArray(seen)) next = items.filter((item) => !seen.includes(item.id));
      localStorage.setItem(storageKey, JSON.stringify(items.map((item) => item.id).slice(0, 200)));
    } catch { return; }
    // Reading the browser store has to wait for hydration.
    queueMicrotask(() => setFresh(next));
  }, [items, storageKey]);
  if (!fresh.length) return null;
  return <section role="status" className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-slate-800">
    <p>지난 방문 이후 새로 올라온 {noun} <strong>{fresh.length}개</strong></p>
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{fresh.slice(0, 5).map((item) => <li key={item.id}><a href={item.href} className="inline-flex min-h-11 items-center font-bold text-brand underline">{item.label}</a></li>)}</ul>
  </section>;
}
