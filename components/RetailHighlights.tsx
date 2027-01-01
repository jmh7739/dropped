import Link from 'next/link';
import RetailHighlightCards from '@/components/RetailHighlightCards';
import {getRetailCatalog} from '@/lib/retailCatalog';
import {canAddToShopping,visibleHighlights} from '@/lib/retail';
export default async function RetailHighlights() {
 const {catalog}=await getRetailCatalog();
 const seen=new Map<string,number>();
 const offers=catalog.offers.filter(o=>o.kind==='product'&&canAddToShopping(o)).sort((a,b)=>b.lastSeenAt.localeCompare(a.lastSeenAt)).filter(o=>{const n=seen.get(o.retailer)??0;if(n>=2)return false;seen.set(o.retailer,n+1);return true;}).slice(0,6);
 // 48시간 안에 확인한 행사가 없으면 홈 첫 화면 자리를 비워 둔다(마트·편의점 메뉴는 그대로 있다).
 if(!visibleHighlights(offers).length)return null;
 return <section aria-labelledby="domestic-shopping-title" className="mb-6 rounded-2xl border border-red-100 bg-red-50/40 p-4 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><h2 id="domestic-shopping-title" className="text-lg font-black">오늘 장보기 전에 확인할 행사</h2><Link href="/store-deals" className="text-sm font-bold text-red-700">마트·편의점 전체 →</Link></div><p className="mt-2 text-sm text-gray-700">상품명에 표시된 규격·묶음을 1개로 계산한 총액입니다. 회원·점포·재고 조건은 상세에서 확인하세요.</p><RetailHighlightCards offers={offers.map(({history:_history,...offer})=>offer)} /></section>;
}
