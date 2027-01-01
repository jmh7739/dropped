'use client';
import { useState } from 'react';
import type { Point } from '@/lib/basketPrices';

const W = 360, H = 210, LEFT = 6, RIGHT = 8, TOP = 24, BOTTOM = 46;
const won = (value: number) => `${value.toLocaleString('ko-KR')}원`;
const date = (day: string) => `${day.slice(0, 4)}년 ${Number(day.slice(4, 6))}월 ${Number(day.slice(6))}일`;
const time = (day: string) => Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`);

/** One-year line of daily average prices. Touch or move over it to read a day. */
export default function GroceryChart({ points, name }: { points: Point[]; name: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const first = time(points[0].day), last = time(points[points.length - 1].day), prices = points.map((point) => point.price);
  const top = Math.max(...prices), low = Math.min(...prices), pad = (top - low) * 0.08 || top * 0.05;
  const x = (point: Point) => LEFT + (time(point.day) - first) / (last - first || 1) * (W - LEFT - RIGHT);
  const y = (price: number) => TOP + (top + pad - price) / (top - low + pad * 2) * (H - TOP - BOTTOM);
  const current = points[picked ?? points.length - 1];
  const months = [...new Set(points.map((point) => point.day.slice(0, 6)))].slice(1).filter((_, index) => index % 3 === 0).map((month) => points.find((point) => point.day.startsWith(month))!);
  const pick = (clientX: number, box: DOMRect) => {
    const at = (clientX - box.left) / box.width * W;
    setPicked(points.reduce((best, point, index) => Math.abs(x(point) - at) < Math.abs(x(points[best]) - at) ? index : best, 0));
  };
  return <figure>
    <p className="text-sm text-gray-700" aria-live="polite"><b className="text-lg text-gray-950">{won(current.price)}</b> · {date(current.day)}</p>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-2xl touch-pan-y" role="img" aria-label={`${name} 1년 가격 그래프. 가장 쌀 때 ${won(low)}, 가장 비쌀 때 ${won(top)}`}
      onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())} onPointerDown={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())} onPointerLeave={() => setPicked(null)}>
      {[top, low].map((price) => <g key={price}><line x1={LEFT} x2={W - RIGHT} y1={y(price)} y2={y(price)} stroke="#e5e7eb" /><text x={LEFT} y={price === top ? y(price) - 7 : y(price) + 16} fontSize="13" fill="#4b5563">{price === top ? '최고' : '최저'} {won(price)}</text></g>)}
      {months.map((point) => <text key={point.day} x={x(point)} y={H - 4} fontSize="13" fill="#4b5563" textAnchor="middle">{Number(point.day.slice(4, 6))}월</text>)}
      <path d={points.map((point, index) => `${index && time(point.day) - time(points[index - 1].day) < 21 * 86_400_000 ? 'L' : 'M'}${x(point).toFixed(1)} ${y(point.price).toFixed(1)}`).join('')} fill="none" stroke="#dc2626" strokeWidth="2" strokeLinejoin="round" />
      {picked !== null && <line x1={x(current)} x2={x(current)} y1={TOP} y2={H - BOTTOM} stroke="#9ca3af" />}
      <circle cx={x(current)} cy={y(current.price)} r="4.5" fill="#dc2626" stroke="#fff" strokeWidth="2" />
    </svg>
    <figcaption className="text-sm text-gray-600">그래프를 누르거나 밀면 날짜별 가격이 나옵니다. 선이 끊긴 곳은 조사가 없던 기간입니다.</figcaption>
  </figure>;
}
