"use client";
import { useEffect, useState } from "react";

/** The stored home is served for a search while the price database is unreachable; say so instead of ignoring the word. */
export default function SearchUnavailable() {
  const [word, setWord] = useState("");
  useEffect(() => {
    const q = (new URLSearchParams(window.location.search).get("q") ?? "").trim().slice(0, 50);
    if (q) queueMicrotask(() => setWord(q));
  }, []);
  if (!word) return null;
  return <section role="status" className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-base leading-7 text-gray-900">
    <p><strong>‘{word}’ 검색 결과를 지금은 불러올 수 없습니다.</strong> 상품 자료 연결이 잠시 멈춰 있습니다. 상품이 없다는 뜻은 아닙니다.</p>
    <p className="mt-1 flex flex-wrap gap-x-5"><a href="/unit-price" className="inline-flex min-h-11 items-center font-bold underline">100g·1개당 가격 계산</a><a href="/guides" className="inline-flex min-h-11 items-center font-bold underline">가격 비교 가이드</a></p>
  </section>;
}
