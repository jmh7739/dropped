import copy
import unittest

import file_feed
from sources.base import RawDeal

DAY = 86400
T0 = 1_798_800_000


def raw(price, ext="1", list_price=None, curated=False, title="테스트 키보드"):
    return RawDeal(platform="cps", external_product_id=ext, title=title, image_url="https://i/x.jpg",
                   product_url="https://p", affiliate_url="https://a", current_price=price,
                   list_price=list_price, category_slug="digital", curated=curated)


class FileFeedTest(unittest.TestCase):
    def test_new_product_is_never_called_a_drop(self):
        feed = file_feed.update(file_feed.empty(), [raw(10000, list_price=50000)], T0)
        self.assertEqual(feed["deals"], [])
        self.assertEqual(len(feed["products"]), 1)

    def test_drop_needs_observed_history(self):
        feed = file_feed.empty()
        for i in range(6):
            file_feed.update(feed, [raw(20000)], T0 + i * file_feed.SLOT)
        self.assertEqual(feed["deals"], [])
        file_feed.update(feed, [raw(15000)], T0 + 6 * file_feed.SLOT)
        self.assertEqual(feed["deals"][0]["baseline_price"], 20000)
        file_feed.update(feed, [raw(20000)], T0 + 7 * file_feed.SLOT)
        self.assertEqual(feed["deals"], [])

    def test_shop_discount_has_no_baseline_and_expires(self):
        feed = file_feed.update(file_feed.empty(), [raw(8000, list_price=10000, curated=True)], T0)
        self.assertIsNone(feed["deals"][0]["baseline_price"])
        file_feed.update(feed, [raw(1500, ext="2")], T0 + 3600)
        self.assertEqual(len(feed["deals"]), 1)
        file_feed.update(feed, [raw(1500, ext="2")], T0 + file_feed.DEAL_TTL + 1)
        self.assertEqual(feed["deals"], [])

    def test_same_slot_keeps_one_point_and_known_id_is_reused(self):
        feed = file_feed.update(file_feed.empty(), [raw(10000)], T0, {("cps", "테스트 키보드"): 77})
        before = copy.deepcopy(feed["products"]["77"]["history"])
        file_feed.update(feed, [raw(9900)], T0 + 60)
        self.assertEqual(len(feed["products"]["77"]["history"]), len(before))
        self.assertEqual(feed["products"]["77"]["history"][-1][1], 9900)

    def test_unseen_products_leave(self):
        feed = file_feed.update(file_feed.empty(), [raw(10000)], T0)
        file_feed.update(feed, [raw(1500, ext="2")], T0 + 15 * DAY)
        self.assertEqual([p["key"] for p in feed["products"].values()], ["cps:2"])


if __name__ == "__main__":
    unittest.main()
