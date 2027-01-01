import { getDeals } from "@/lib/deals";
import { formatWon } from "@/lib/format";
import { SITE_URL as SITE } from "@/lib/site";

export const revalidate = 600;

function esc(s: string): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET() {
  // A database outage must not break feed readers: answer with a valid, empty feed and retry soon.
  let available = true;
  const deals = (await getDeals({ sort: "recent" }).catch((error) => {
    console.error("feed listing unavailable", error);
    available = false;
    return [];
  }))
    .filter((d) => d.status !== "ended")
    .slice(0, 40);

  const items = deals
    .map(
      (d) => `
    <item>
      <title>${esc(d.title)} — ${formatWon(d.currentPrice)}</title>
      <link>${SITE}/price/${d.productId}</link>
      <guid isPermaLink="true">${SITE}/price/${d.productId}</guid>
      <category>${esc(d.categoryName)}</category>
      <description>${esc(d.categoryName)} · ${formatWon(d.currentPrice)}${d.mallName ? ` · ${esc(d.mallName)}` : ""}</description>
      <pubDate>${new Date(d.detectedAt).toUTCString()}</pubDate>
    </item>`
    )
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>떨어졌다 — 실시간 특가·핫딜</title>
    <link>${SITE}</link>
    <description>평소 판매가보다 진짜 싸진 특가만 모아드립니다.</description>
    <language>ko</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": available ? "public, s-maxage=600, stale-while-revalidate=1200" : "public, s-maxage=60",
    },
  });
}
