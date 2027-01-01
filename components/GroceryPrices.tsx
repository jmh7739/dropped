'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { basketTotal, movers, type BasketItem, type Change, type Span } from '@/lib/basketPrices';

const KEY = 'dropped:basket:v1';
const SPANS: [Span, string, string][] = [['week', '지난주', '와'], ['month', '지난달', '과'], ['year', '작년 이맘때', '와']];
const won = (value: number) => `${Math.round(value).toLocaleString('ko-KR')}원`;
const day = (value: string) => `${Number(value.slice(4, 6))}월 ${Number(value.slice(6))}일`;
const chip = (on: boolean) => `min-h-11 rounded-full border px-4 text-sm font-bold ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-800'}`;

function ChangeText({ change, label, josa }: { change: Change; label: string; josa: string }) {
  if (!change) return <span className="text-gray-600">{label} 비교 자료 없음</span>;
  if (Math.abs(change.percent) < 1) return <span className="text-gray-700">{label}{josa} 비슷</span>;
  const down = change.percent < 0;
  return <span className={`font-bold ${down ? 'text-blue-700' : 'text-red-700'}`}>{label}보다 {Math.abs(change.percent)}% {down ? '내림 ▼' : '오름 ▲'}</span>;
}

function readCounts(): Record<string, number> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, n]) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 99)) as Record<string, number> : {};
  } catch { return {}; }
}

export default function GroceryPrices({ items }: { items: BasketItem[] }) {
  const [span, setSpan] = useState<Span>('week'), [group, setGroup] = useState(''), [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => { queueMicrotask(() => setCounts(readCounts())); }, []);
  const [, label, josa] = SPANS.find(([id]) => id === span)!;
  const groups = [...new Set(items.map((item) => item.group))];
  const change = (id: string, by: number) => {
    const next = { ...counts, [id]: Math.max(0, Math.min(99, (counts[id] || 0) + by)) };
    if (!next[id]) delete next[id];
    setCounts(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not remembered in private mode */ }
  };
  const total = basketTotal(items, counts), gap = total.mart - total.market;
  return <>
    <div role="group" aria-label="비교 기준" className="flex flex-wrap gap-2">{SPANS.map(([id, name, and]) => <button type="button" key={id} aria-pressed={span === id} onClick={() => setSpan(id)} className={chip(span === id)}>{name}{and} 비교</button>)}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      {(['down', 'up'] as const).map((direction) => {
        const rows = movers(items, span, direction);
        return <section key={direction} className={`rounded-2xl border p-4 ${direction === 'down' ? 'border-blue-200 bg-blue-50' : 'border-red-200 bg-red-50'}`}>
          <h2 className="text-lg font-extrabold">{label}보다 {direction === 'down' ? '싸진 것' : '비싸진 것'}</h2>
          {rows.length ? <ul className="mt-2 divide-y divide-black/5">{rows.map((item) => <li key={item.id} className="flex items-baseline justify-between gap-3 py-2"><Link prefetch={false} href={`/market-prices/${item.id}`} className="font-bold underline decoration-black/20 underline-offset-4">{item.name}</Link><span className="text-right text-sm"><b className={`text-base ${direction === 'down' ? 'text-blue-700' : 'text-red-700'}`}>{direction === 'down' ? '▼' : '▲'} {Math.abs(item[span]!.percent)}%</b> <span className="text-gray-700">{won(item.price)}/{item.unit}</span></span></li>)}</ul> : <p className="mt-2 text-sm text-gray-700">3% 넘게 움직인 품목이 없습니다.</p>}
        </section>;
      })}
    </div>

    <section aria-live="polite" className="rounded-2xl border border-gray-200 bg-white p-4">
      <h2 className="text-lg font-extrabold">내 장바구니 {total.kinds > 0 && <span className="text-brand">{won(total.total)}</span>}</h2>
      {total.kinds === 0 ? <p className="mt-1 text-sm leading-6 text-gray-700">아래에서 + 를 눌러 담으면 합계와 대형마트·전통시장 차이를 계산합니다. 다음에 와도 그대로 남아 있습니다.</p> : <>
        <p className="mt-1 text-sm text-gray-700">{total.kinds}가지 · 조사 평균가 기준</p>
        {total.compared > 0 && <p className="mt-2 leading-7">대형마트 {won(total.mart)} · 전통시장 {won(total.market)} → {Math.abs(gap) < 100 ? <b>거의 같습니다</b> : <b>{gap > 0 ? '전통시장이' : '대형마트가'} {won(Math.abs(gap))} 쌉니다</b>}{total.compared < total.kinds && <span className="block text-sm text-gray-700">둘 다 조사된 {total.compared}가지만 비교한 금액입니다.</span>}</p>}
        <button type="button" onClick={() => { setCounts({}); try { localStorage.removeItem(KEY); } catch { /* nothing stored */ } }} className="mt-2 min-h-11 text-sm font-bold text-gray-700 underline">비우기</button>
      </>}
    </section>

    <div role="group" aria-label="품목 종류" className="flex flex-wrap gap-2">{['', ...groups].map((name) => <button type="button" key={name} aria-pressed={group === name} onClick={() => setGroup(name)} className={chip(group === name)}>{name || '전체'}</button>)}</div>
    {groups.filter((name) => !group || name === group).map((name) => <section key={name}>
      <h2 className="mb-2 text-lg font-extrabold">{name}</h2>
      <ul className="grid gap-2 sm:grid-cols-2">{items.filter((item) => item.group === name).map((item) => <li key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <div className="min-w-0">
          <h3 className="font-bold"><Link prefetch={false} href={`/market-prices/${item.id}`} className="inline-flex min-h-11 items-center gap-1.5 underline decoration-gray-300 underline-offset-4 hover:decoration-gray-900">{item.name} <span className="text-sm font-medium text-gray-600">{item.unit}</span></Link></h3>
          <p className="text-xl font-extrabold">{won(item.price)}</p>
          <p className="text-sm leading-6"><ChangeText change={item[span]} label={label} josa={josa} /></p>
          <p className="text-sm leading-6 text-gray-700">{item.mart && item.market ? `마트 ${won(item.mart)} · 시장 ${won(item.market)}` : item.byCity ? `전국 ${item.shops}개 지역 평균` : `전국 ${item.shops}곳 평균`}</p>
          {item.day !== items[0].day && <p className="text-sm text-gray-600">{day(item.day)} 조사</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {counts[item.id] > 0 && <><button type="button" aria-label={`${item.name} 하나 빼기`} onClick={() => change(item.id, -1)} className="h-11 w-11 rounded-full border border-gray-300 text-xl font-bold">−</button><span className="min-w-6 text-center font-extrabold">{counts[item.id]}</span></>}
          <button type="button" aria-label={`${item.name} 담기`} onClick={() => change(item.id, 1)} className="h-11 w-11 rounded-full bg-brand text-xl font-bold text-white">+</button>
        </div>
      </li>)}</ul>
    </section>)}
  </>;
}
