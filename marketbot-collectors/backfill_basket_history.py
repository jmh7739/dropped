"""One-time fill of a year of daily average prices for the grocery basket.

Run by hand: python marketbot-collectors/backfill_basket_history.py
Days already stored by the daily collector are kept as they are.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
import sys

from collect_basket_prices import BASKET, MIN_SHOPS, OUT, fetch, mean, shop_prices
from collect_public_data import KEY, KST


def main():
    if not KEY:
        sys.exit('PUBLIC_DATA_SERVICE_KEY is not set')
    today = datetime.now(KST).replace(tzinfo=None)
    sources = sorted({(entry[3], entry[4]) for entry in BASKET})
    chunks = [(source, today - timedelta(days=start + 13), today - timedelta(days=start)) for source in sources for start in range(0, 378, 14)]
    found = {entry[0]: {} for entry in BASKET}

    def load(chunk):
        (category, item), start, end = chunk
        try:
            return chunk, fetch(category, item, start, end)
        except Exception as exc:  # never print the message: it may hold the keyed URL
            print(f'{category}-{item} {start:%Y%m%d}: {type(exc).__name__}', file=sys.stderr)
            return chunk, []

    with ThreadPoolExecutor(4) as pool:
        for (source, _, _), rows in pool.map(load, chunks):
            for key, _, _, category, item, variety, grade, unit in BASKET:
                if (category, item) == source:
                    for day, shops in shop_prices(rows, variety, grade, unit).items():
                        if len(shops) >= MIN_SHOPS:
                            found[key][day] = mean(shops.values())
    data = json.loads(OUT.read_text(encoding='utf-8'))
    for key, points in found.items():
        data['history'][key] = dict(sorted({**points, **data['history'].get(key, {})}.items())[-400:])
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print({key: len(points) for key, points in data['history'].items()})


if __name__ == '__main__':
    main()
