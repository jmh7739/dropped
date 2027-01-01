"""Collect official retail survey prices for everyday groceries (aT, data.go.kr 15156057).

For each item the latest survey day is averaged over all surveyed shops, and
compared with about a week, a month and a year earlier using only the shops
surveyed on both days. Nothing is estimated: a missing comparison stays null.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
import json
import sys

from collect_public_data import KEY, KST, items, request

OUT = Path(__file__).resolve().parent.parent / 'marketbot-data' / 'basket-prices.json'
MIN_SHOPS = 4
# id, label, group, category code, item code, variety (None = any season), grade, unit
BASKET = [
    ('rice', '쌀', '곡물·채소', '100', '111', '20kg', None, '20kg'),
    ('potato', '감자', '곡물·채소', '100', '152', None, '상품', '100g'),
    ('cabbage', '배추', '곡물·채소', '200', '211', None, '상품', '1포기'),
    ('radish', '무', '곡물·채소', '200', '231', None, '상품', '1개'),
    ('carrot', '당근', '곡물·채소', '200', '232', '무세척(국산)', '상품', '1kg'),
    ('onion', '양파', '곡물·채소', '200', '245', None, '상품', '1kg'),
    ('green-onion', '대파', '곡물·채소', '200', '246', '대파', '상품', '1kg'),
    ('garlic', '깐마늘', '곡물·채소', '200', '258', '깐마늘(국산)', '상품', '1kg'),
    ('round-cabbage', '양배추', '곡물·채소', '200', '212', None, '상품', '1포기'),
    ('spinach', '시금치', '곡물·채소', '200', '213', None, '상품', '100g'),
    ('lettuce', '상추(적)', '곡물·채소', '200', '214', '적', '상품', '100g'),
    ('cucumber', '오이(다다기)', '곡물·채소', '200', '223', '다다기계통', '상품', '10개'),
    ('zucchini', '애호박', '곡물·채소', '200', '224', '애호박', '상품', '1개'),
    ('chili', '청양고추', '곡물·채소', '200', '242', '청양고추', '상품', '100g'),
    ('paprika', '파프리카', '곡물·채소', '200', '256', None, '상품', '1개'),
    ('king-oyster', '새송이버섯', '곡물·채소', '300', '317', None, '상품', '100g'),
    ('apple', '사과(후지)', '과일', '400', '411', '후지', '상품', '10개'),
    ('pear', '배(신고)', '과일', '400', '412', '신고', '상품', '10개'),
    ('mandarin', '감귤(노지)', '과일', '400', '415', '노지', None, '10개'),
    ('banana', '바나나', '과일', '400', '418', None, '상품', '100g'),
    ('shine-muscat', '샤인머스켓', '과일', '400', '414', '샤인머스켓', None, '2kg'),
    ('strawberry', '딸기(설향)', '과일', '200', '226', '설향', '상품', '500g'),
    ('tomato', '토마토', '과일', '200', '225', '토마토', '상품', '1kg'),
    ('pork-belly', '돼지 삼겹살', '고기·계란·우유', '500', '4304', '삼겹살', None, '100g'),
    ('pork-neck', '돼지 목살', '고기·계란·우유', '500', '4304', '목심', None, '100g'),
    ('beef-sirloin', '한우 등심 1등급', '고기·계란·우유', '500', '4301', '등심', '1등급', '100g'),
    ('beef-import', '미국산 소갈비살', '고기·계란·우유', '500', '4401', '갈비살', '미국산', '100g'),
    ('chicken', '닭고기', '고기·계란·우유', '500', '9901', '육계(kg)', None, '1kg'),
    ('egg', '계란 30구(일반란)', '고기·계란·우유', '500', '9903', 'XL30구', '일반란', '30구'),
    ('milk', '흰우유', '고기·계란·우유', '500', '9908', '흰우유', None, '1L'),
    ('mackerel', '고등어(국산 생물)', '수산물', '600', '611', '국산(냉장)', '大', '1마리'),
    ('hairtail', '갈치(국산 냉동)', '수산물', '600', '613', '국산(냉동)', '大', '1마리'),
    ('squid', '오징어(연근해 냉동)', '수산물', '600', '619', '연근해(냉동)', '中', '1마리'),
    ('shrimp', '흰다리새우(수입 냉동)', '수산물', '600', '654', '흰다리새우(수입냉동)', None, '10마리'),
    ('anchovy', '마른멸치(중멸)', '수산물', '600', '638', '마른멸치', '중멸', '100g'),
    ('laver', '마른김', '수산물', '600', '641', '마른김', None, '10장'),
]


def fetch(category, item, start, end):
    rows = []
    for page in range(1, 11):
        data = json.loads(request('B552845/perDay/price', {
            'pageNo': str(page), 'numOfRows': '1000', 'returnType': 'JSON',
            'cond[exmn_ymd::GTE]': start.strftime('%Y%m%d'), 'cond[exmn_ymd::LTE]': end.strftime('%Y%m%d'),
            'cond[ctgry_cd::EQ]': category, 'cond[item_cd::EQ]': item, 'cond[se_cd::EQ]': '01'}))
        received = items(data)
        rows += received
        if len(received) < 1000:
            return rows
    raise ValueError('basket response exceeded page limit')


def shop_prices(rows, variety, grade, unit):
    """{day: {shop: price}} for exactly the wanted variety, grade and unit."""
    days = {}
    for row in rows:
        if (variety and row.get('vrty_nm') != variety) or (grade and row.get('grd_nm') != grade):
            continue
        if f"{row.get('unit_sz', '')}{row.get('unit', '')}" != unit:
            continue
        try:
            price = float(row.get('exmn_dd_prc') or 0)
        except ValueError:
            continue
        # Livestock rows name only the city, not the shop.
        day, shop = str(row.get('exmn_ymd', '')), (str(row.get('sgg_nm') or ''), str(row.get('mrkt_nm') or ''))
        if price > 0 and len(day) == 8 and any(shop):
            days.setdefault(day, {}).setdefault(shop, []).append(price)
    return {day: {shop: sum(values) / len(values) for shop, values in shops.items()} for day, shops in days.items()}


def latest(days):
    enough = [day for day, shops in days.items() if len(shops) >= MIN_SHOPS]
    return max(enough) if enough else None


def mean(values):
    values = list(values)
    return round(sum(values) / len(values)) if values else None


def summarize(now, past):
    """`now` is one day's {shop: price}; `past` maps a label to (day, {shop: price})."""
    marts = [price for (_, shop), price in now.items() if shop.endswith('-유통')]
    markets = [price for (_, shop), price in now.items() if shop and not shop.endswith('-유통')]
    result = {'price': mean(now.values()), 'shops': len(now), 'byCity': not any(shop for _, shop in now),
              'mart': mean(marts) if len(marts) >= 3 else None, 'market': mean(markets) if len(markets) >= 3 else None}
    for label, found in past.items():
        result[label] = None
        if found:
            day, before = found
            common = now.keys() & before.keys()
            if len(common) >= MIN_SHOPS:
                old, new = mean(before[s] for s in common), mean(now[s] for s in common)
                result[label] = {'day': day, 'percent': round((new - old) / old * 100, 1), 'difference': new - old, 'shops': len(common)}
    return result


def collect(entry, today):
    key, label, group, category, item, variety, grade, unit = entry
    recent = shop_prices(fetch(category, item, today - timedelta(days=6), today), variety, grade, unit)
    day = latest(recent)
    if not day:
        return None
    base, past = datetime.strptime(day, '%Y%m%d'), {}
    for name, back in (('week', 7), ('month', 30), ('year', 364)):
        target = base - timedelta(days=back)
        days = shop_prices(fetch(category, item, target - timedelta(days=2), target + timedelta(days=2)), variety, grade, unit)
        found = latest(days)
        past[name] = (found, days[found]) if found else None
    return {'id': key, 'name': label, 'group': group, 'unit': unit, 'day': day, **summarize(recent[day], past)}


def main():
    if not KEY:
        sys.exit('PUBLIC_DATA_SERVICE_KEY is not set')
    now = datetime.now(KST)
    old = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    if old.get('checkedAt') and now - datetime.fromisoformat(old['checkedAt']) < timedelta(hours=10):
        print('Basket prices are recent enough')
        return

    def safe(entry):
        try:
            return collect(entry, now.replace(tzinfo=None))
        except Exception as exc:  # never print the message: it may hold the keyed URL
            print(f'{entry[0]}: {type(exc).__name__}', file=sys.stderr)
            return None

    with ThreadPoolExecutor(3) as pool:
        found = [row for row in pool.map(safe, BASKET) if row]
    if len(found) < len(BASKET) * 0.7:
        sys.exit(f'only {len(found)} of {len(BASKET)} basket items were collected')
    history = old.get('history', {})
    for row in found:
        points = {**history.get(row['id'], {}), row['day']: row['price']}
        history[row['id']] = dict(sorted(points.items())[-400:])
    OUT.write_text(json.dumps({'checkedAt': now.isoformat(timespec='seconds'), 'items': found, 'history': history},
                              ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{len(found)} of {len(BASKET)} basket items')


if __name__ == '__main__':
    main()
