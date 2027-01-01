const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies = {}) {
  const result = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, { exports: result.exports, module: result, Date, Number, Map,
    require: id => { if (id in dependencies) return dependencies[id]; throw new Error(id); } });
  return result.exports;
}

const noSnapshot = { getFeedDeals: async () => null, getSnapshotIndex: async () => null, getSnapshotProduct: async () => null, toPricePoints: () => [] };

async function main() {
  const { deriveUnitPrice } = load('lib/unitPrice.ts');
    for (const [title, price, expected] of [
      ['통버블 19kg 일반세탁기 WA80F19E8L', 609000, null],
      ['모델 ABC18L20', 50000, null],
      ['생수 1.5L 12병', 18000, '1L당 1,000원'],
    ['무라벨 2L, 12개', 12360, '1L당 515원'],
    ['500ml 40개입', 14930, '1L당 747원'],
    ['900ml 12병', 12900, '1L당 1,194원'],
    ['2L 24펫', 19900, '1L당 415원'],
    ['2리터 12개', 12360, '1L당 515원'],
    ['500ml x 40', 14930, '1L당 747원'],
    ['2L', 1000, '1L당 500원'],
    ['2L/500ml 선택', 1000, null],
    ['500ml 1+1', 1000, null],
    ['500ml 묶음', 1000, null],
    ['2L 12개 x 2박스', 1000, null],
    ['500ml 0개', 1000, null],
  ]) assert.equal(deriveUnitPrice(title, price), expected, title);
  assert.equal(deriveUnitPrice('2L 12개', 12360, '1L당 6,180원'), '1L당 515원');
  const { listDiscountRate } = load('lib/format.ts');
  assert.equal(listDiscountRate(14530, 9030), 38, 'badge and detail discount must use the same price calculation');
  assert.equal(listDiscountRate(100, 120), 0, 'invalid list price must not create a discount');

  const { priceStats, dealVerdict, isFreshPriceObservation, stalePriceVerdict } = load('lib/priceReport.ts');
  const fixedNow = Date.parse('2026-10-10T12:00:00Z');
  assert.equal(isFreshPriceObservation('2026-10-08T12:00:00Z', fixedNow), true);
  assert.equal(isFreshPriceObservation('2026-10-08T11:59:59Z', fixedNow), false);
  assert.equal(isFreshPriceObservation(null, fixedNow), false);
  assert.equal(isFreshPriceObservation('2026-10-11T12:00:00Z', fixedNow), false);
  assert.equal(stalePriceVerdict().title, '가격 재확인 필요');
  const { rowToDeal } = load('lib/deals.ts', {
    './supabase': { supabase: null }, './types': {}, './dropMetrics': {}, './priceHistory': {}, './priceSnapshot': noSnapshot, './ttlCache': { withTtlCache: (_key, _ttl, load) => load() },
    './format': { listDiscountRate }, './unitPrice': { deriveUnitPrice },
    './priceReport': { priceStats }, react: { cache: fn => fn },
  });
  const newer = new Date(Date.now() - 60_000).toISOString();
  const earlier = new Date(Date.now() - 3600_000).toISOString();
  const reconciled = rowToDeal({ deal_id: 1, product_id: 11166, platform: 'aliexpress', title: 'POLVCDG X9',
    list_price: 40000, current_price: 26392, avg30_price: 33317, discount_vs_avg: 21,
    is_lowest_ever: true, status: 'active', checked_at: earlier, detected_at: earlier,
    baseline_price: 33317, history_points: 20 }, [
      { price: 26392, collectedAt: earlier }, { price: 29999, collectedAt: newer },
    ]);
  assert.equal(reconciled.currentPrice, 29999, 'home deal card must use the detail page latest observed price');
  assert.equal(reconciled.checkedAt, newer);
  assert.equal(reconciled.isLowestEver, false, 'an earlier low must not remain a current-low badge');
  assert.equal(reconciled.discountVsList, 25, 'list discount must follow the reconciled price');
  const leanListing = rowToDeal({ deal_id: 10, product_id: 100, platform: 'cps', title: 'Test product',
    current_price: 100, status: 'active', checked_at: newer, detected_at: earlier }, [
    { price: 120, collectedAt: new Date(Date.now() - 2 * 86400000).toISOString() },
    { price: 100, collectedAt: newer },
  ]);
  assert.equal(leanListing.historyPointCount, 2, 'listing history should supply observed-day evidence without a view aggregate');
  assert.equal(leanListing.trackedDays, 1, 'listing history should supply tracking duration without a view aggregate');
  const failedQuery = { select() { return this; }, not() { return this; }, is() { return this; }, eq() { return this; }, order() { return this; }, range() { return this; }, then(resolve) { return Promise.resolve({ data: null, error: { code: '57014' } }).then(resolve); } };
  const { getDeals: getFailedDeals, getCuratedDeals: getFailedCurated } = load('lib/deals.ts', {
    './ttlCache': { withTtlCache: (_key, _ttl, load) => load() }, './supabase': { supabase: { from: () => failedQuery } }, './types': {}, './dropMetrics': {}, './priceHistory': {}, './priceSnapshot': noSnapshot,
    './format': { listDiscountRate }, './unitPrice': { deriveUnitPrice }, './priceReport': { priceStats },
  });
  await assert.rejects(getFailedDeals(), /Deal listing unavailable: 57014/, 'a timed-out listing must not become zero deals');
  await assert.rejects(getFailedCurated(), /Deal listing unavailable: 57014/, 'a timed-out curated listing must not become zero deals');
  // Listings, curated picks and related deals share one read of the active list.
  let listingReads = 0;
  const activeRows = [
    { deal_id: 1, product_id: 1, platform: 'cps', title: '생수 2L 12병', category_slug: 'food', baseline_price: 100, current_price: 90, status: 'active', like_count: 40, checked_at: newer, detected_at: newer },
    { deal_id: 2, product_id: 2, platform: 'aliexpress', title: '생수 500ml 40병', category_slug: 'food', baseline_price: null, list_price: 80, current_price: 50, status: 'active', like_count: 0, checked_at: newer, detected_at: newer },
    { deal_id: 3, product_id: 3, platform: 'cps', title: 'USB 충전기', category_slug: 'digital', baseline_price: 200, current_price: 150, status: 'active', like_count: 0, checked_at: newer, detected_at: newer },
  ];
  const countingQuery = { select() { return this; }, eq() { return this; }, order() { return this; }, range() { return this; }, then(resolve) { listingReads += 1; return Promise.resolve({ data: activeRows, error: null }).then(resolve); } };
  const { withTtlCache, clearTtlCache } = load('lib/ttlCache.ts');
  clearTtlCache();
  const shared = load('lib/deals.ts', {
    './ttlCache': { withTtlCache }, './supabase': { supabase: { from: () => countingQuery } }, './types': { HOT_LIKE_THRESHOLD: 30 },
    './dropMetrics': { headlineDropRate: () => 0, hotDealScore: () => 0, dropScore: () => ({}) }, './priceHistory': { readPriceHistory: async () => new Map() },
    './priceSnapshot': noSnapshot, './format': { listDiscountRate }, './unitPrice': { deriveUnitPrice }, './priceReport': { priceStats },
  });
  const food = await shared.getDeals({ category: 'food' });
  await shared.getDeals({ category: 'digital', hotOnly: true });
  await shared.getDeals({ q: '충전기' });
  const curated = await shared.getCuratedDeals('recent', 'food');
  await shared.getRelatedDeals('food', 1, 6, '생수 2L 12병');
  assert.equal(listingReads, 1, 'listing variants must not repeat the database read');
  assert.equal(JSON.stringify(food.map(d => d.productId)), '[1]');
  assert.equal(JSON.stringify(curated.map(d => d.productId)), '[2]');
  const newerView = rowToDeal({ deal_id: 2, product_id: 11166, platform: 'aliexpress', title: 'POLVCDG X9',
    current_price: 31000, avg30_price: 33000, discount_vs_avg: 6, is_lowest_ever: false,
    status: 'active', checked_at: newer, detected_at: earlier }, [
      { price: 26392, collectedAt: earlier },
    ]);
  assert.equal(newerView.currentPrice, 31000, 'an older history point must not replace a newer deal observation');
  assert.equal(newerView.checkedAt, newer);
  const now = Date.now();
  const at = days => new Date(now - days * 86400000).toISOString();
  const stats = priceStats([{price:100,collectedAt:at(14)},{price:120,collectedAt:at(13)}],120);
  assert.equal(stats.trackedDays, 1, 'collection outage must not increase tracking duration');
  assert.equal(stats.enoughData, false);
  const clean = priceStats([{price:0,collectedAt:at(1)},{price:1,collectedAt:'invalid'},
    {price:1,collectedAt:at(-2)},{price:100,collectedAt:at(1)}],100);
  assert.equal(clean.points, 1);
  assert.equal(clean.observedDays, 1);
  const repeated = priceStats([
    {price:100,collectedAt:at(3)}, {price:100,collectedAt:new Date(now-3*86400000+1000).toISOString()},
    {price:200,collectedAt:at(2)}, {price:300,collectedAt:at(1)},
  ],100);
  assert.equal(repeated.avg30, 200, '같은 날 반복 수집은 일별 평균을 왜곡하지 않아야 함');
  assert.equal(repeated.observedDays, 3);
  assert.equal(priceStats([{price:1,collectedAt:at(1)}],0),null);
  assert.equal(priceStats([{price:100,collectedAt:at(100)},{price:100,collectedAt:at(0)}],100).lowestLabel,'90일 최저가');
  assert.equal(priceStats([{price:100,collectedAt:at(12)},{price:100,collectedAt:at(0)}],100).lowestLabel,'추적 12일 최저가');
  assert.equal(priceStats([{price:100,collectedAt:at(89.9)},{price:100,collectedAt:at(0)}],100).lowestLabel,'추적 89일 최저가');
  assert.equal(priceStats([{price:100,collectedAt:at(1)},{price:100,collectedAt:at(0)}],100).percentile,0,
    '동일한 최저 가격은 상위 가격대가 아니라 최저 구간으로 표시');
  assert.doesNotMatch(dealVerdict({discountVsAvg:20,avg30Price:120,currentPrice:100,isLowestEver:true,
    trackedDays:90,historyPointCount:100}).reason,/역대/);

  const {isVerifiedListing,isVerifiedBestDeal,trackingStage,dropScore} = load('lib/dropMetrics.ts');
  assert.equal(isVerifiedListing({}), true);
  assert.equal(isVerifiedListing({sec:'best'}), true);
  assert.equal(isVerifiedListing({scope:'domestic'}), true);
  assert.equal(isVerifiedListing({scope:'overseas'}), true);
  assert.equal(isVerifiedListing({q:'ssd',scope:'domestic'}), false);
  const candidate = {platform:'coupang',categorySlug:'digital',discountVsAvg:30,discountVsList:0,
    isLowestEver:true,likeCount:0,clickCount:0,baselinePrice:143,currentPrice:100,
    trackedDays:14,checkedAt:new Date().toISOString(),avg30Price:143,isCurated:false,
    historyPointCount:19};
  assert.equal(isVerifiedBestDeal(candidate),false,'19회 관측은 검증 딜이 아님');
  assert.equal(isVerifiedBestDeal({...candidate,historyPointCount:20}),true);
  assert.equal(isVerifiedBestDeal({...candidate,historyPointCount:20,isPriceError:true}),false,
    '가격 오류 의심 상품은 검증된 핫딜 목록에 게시하지 않아야 함');
  assert.equal(isVerifiedBestDeal({...candidate,historyPointCount:20,avg30Price:null,discountVsList:50}),false,
    '판매처 정가 할인만으로 가격 이력 검증을 통과하지 않아야 함');
  assert.equal(trackingStage(30,14).label,'가격 기록 축적 중',
    '추적 기간만 길고 관측이 적으면 판정 가능으로 표시하지 않아야 함');
  assert.equal(isVerifiedBestDeal({...candidate,trackedDays:13,historyPointCount:20}),false);
  assert.equal(isVerifiedBestDeal({...candidate,historyPointCount:20,checkedAt:new Date(Date.now()-25*3600000).toISOString()}),false,
    '24시간 넘게 확인하지 못한 가격은 검증 핫딜에서 제외');
  for (const checkedAt of ['invalid-date', new Date(Date.now()+3600000).toISOString(), null]) {
    const unverified = {...candidate,historyPointCount:20,checkedAt};
    assert.equal(isVerifiedBestDeal(unverified), false, '관측 시각이 없거나 미래면 검증 핫딜에서 제외');
    assert.equal(dropScore(unverified).score, null, '관측 시각이 없거나 미래면 가격 점수를 보류');
  }

  const rows = Array.from({length:2005}, (_,i) => ({id:i+1,product_id:i%2+1,price:100+i,
    collected_at:new Date(Date.now()-86400000+i*1000).toISOString()}));
  const pages=[];
  const fake={ from(table) {
    assert.equal(table,'price_history');
    let start=0,end=999;
    return { select(){return this},gt(){return this},lte(){return this},in(){return this},
      order(){return this},gte(){return this},range(a,b){start=a;end=b;return this},
      then(resolve){pages.push(start);return Promise.resolve(resolve({data:rows.slice(start,end+1),error:null}))} };
  }};
  const {readPriceHistory}=load('lib/priceHistory.ts',{'./supabase':{supabase:fake},'./priceSnapshot':noSnapshot});
  const grouped=await readPriceHistory([1,2]);
  assert.equal(grouped.get(1).length+grouped.get(2).length,2005);
  assert.equal(grouped.get(1).at(-1).price,2104,'latest price must survive API pagination');
  assert.deepEqual(pages,[0,1000,2000]);
  const failing = load('lib/priceHistory.ts',{'./priceSnapshot':noSnapshot,'./supabase':{supabase:{from(){return {
    select(){return this},gt(){return this},lte(){return this},in(){return this},order(){return this},range(){return this},
    then(resolve){return Promise.resolve(resolve({data:null,error:{code:'network_failure'}}))},
  }}}}});
  await assert.rejects(failing.readPriceHistory([1]),/unavailable/);
  const { leadWithProductName } = load('lib/productTitle.ts');
  assert.equal(leadWithProductName('2026 New Hot Sale Wireless Earphones TWS'), 'Wireless Earphones TWS · 2026 New Hot Sale');
  assert.equal(leadWithProductName('삼성 갤럭시 버즈'), '삼성 갤럭시 버즈');
  const { COUPANG_PARTNERS_NOTICE } = load('lib/affiliate.ts');
  assert.equal(COUPANG_PARTNERS_NOTICE, '이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.');
  for (const file of ['components/DealGrid.tsx', 'components/GoldboxBanner.tsx', 'app/price/[id]/page.tsx', 'app/page.tsx']) {
    assert.match(fs.readFileSync(file, 'utf8'), /CoupangPartnersNotice/, `${file} must show the Coupang Partners notice near affiliate links`);
  }
  const { purchaseSummary } = load('lib/purchaseSummary.ts');
  const sumStats = { current: 9000, avg30: 10000, min90: 9000, minAll: 9000, points: 40, observedDays: 20, trackedDays: 20,
    percentile: 0, isLowest: true, lowestLabel: '추적 20일 최저가', enoughData: true };
  const summary = purchaseSummary({ current: 9000, stats: sumStats, platform: 'aliexpress', shippingFee: 3000,
    lastCheckedAt: '2026-11-14T00:30:00Z', fresh: true });
  assert.ok(summary.paragraphs[0].includes("10%(1,000원) 낮습니다"));
  assert.match(summary.headline, /가장 낮은/);
  assert.ok(summary.checklist.some((line) => line.includes('12,000원')), 'shipping total must be shown');
  assert.ok(summary.checklist.some((line) => line.includes('해외직구')));
  assert.equal(summary.checkedLabel, '2026년 11월 14일 09:30 (한국 시간)');
  const stale = purchaseSummary({ current: 9000, stats: sumStats, platform: 'coupang', shippingFee: null, lastCheckedAt: null, fresh: false });
  assert.match(stale.headline, /48시간/);
  console.log('PASS: latest deal price reconciliation, invalid/future prices, actual tracking duration, honest minimum labels, multi-page latest prices, failed fetch');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
