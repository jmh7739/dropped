import unittest

from collect_basket_prices import BASKET, latest, shop_prices, summarize


def row(shop, price, day='20261231', variety='월동', grade='상품'):
    return {'sgg_nm': '서울', 'mrkt_nm': shop, 'exmn_dd_prc': price, 'exmn_ymd': day, 'vrty_nm': variety, 'grd_nm': grade, 'unit_sz': '1', 'unit': '포기'}


class BasketTest(unittest.TestCase):
    def test_keeps_only_the_wanted_grade_and_unit(self):
        days = shop_prices([row('A-유통', '3000'), row('A-유통', '9', grade='중품'), row('경동', '0')], None, '상품', '1포기')
        self.assertEqual(days, {'20261231': {('서울', 'A-유통'): 3000.0}})

    def test_a_day_with_few_shops_is_not_used(self):
        self.assertIsNone(latest({'20261231': {1: 1}}))

    def test_compares_only_shops_surveyed_on_both_days(self):
        now = {('서울', s): p for s, p in {'A-유통': 100, 'B-유통': 100, 'C-유통': 100, '경동': 200, '부전': 300, '새시장': 9000}.items()}
        before = {k: v * 2 for k, v in now.items() if k[1] != '새시장'}
        result = summarize(now, {'week': ('20261224', before), 'year': None})
        self.assertEqual((result['week']['percent'], result['week']['shops'], result['mart']), (-50.0, 5, 100))
        self.assertIsNone(result['year'])

    def test_rows_without_a_shop_name_are_not_called_a_market(self):
        days = shop_prices([{**row(None, '2500'), 'sgg_nm': city} for city in ('서울', '부산', '대구', '인천')], None, '상품', '1포기')
        result = summarize(days['20261231'], {})
        self.assertEqual((result['shops'], result['byCity'], result['market'], result['mart']), (4, True, None, None))

    def test_ids_are_unique(self):
        self.assertEqual(len({entry[0] for entry in BASKET}), len(BASKET))


if __name__ == '__main__':
    unittest.main()
