"""DB가 사용량 한도(402)로 막힌 동안 수집 결과를 파일로 이어 가는 대체 저장소.

- DB에는 아무 요청도 보내지 않는다. 막힘이 풀리면 run.py의 원래 경로가 그대로 다시 쓰인다.
- 판정 기준(price_quality, detect)은 DB 경로와 같다. 이력은 이 파일이 직접 관측한 가격만 쓴다.
- 파일은 GitHub 릴리스 자산(live-prices)으로 올리고, 사이트 재빌드가 정적 사본에 합친다.
"""
from __future__ import annotations

import json
import os
import time
import traceback
import zlib
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path

import config
import db
import detect
import price_quality

VERSION = 1
ID_BASE = 900_000_000          # DB 번호와 겹치지 않는 임시 상품 번호 구간
ID_SPAN = 90_000_000
SLOT = 6 * 3600                # 이력은 6시간마다 마지막 관측 하나만 보관
KEEP_HISTORY = 90 * 86400
KEEP_UNSEEN = 14 * 86400
DEAL_TTL = 6 * 3600            # 한두 번 수집이 빠져도 바로 내리지 않는다
FEED_URL = "https://github.com/jmh7739/dropped/releases/download/live-prices/live-prices.json"
INDEX_URL = "https://dropped.kr/snapshot/index.json"
HISTORY_URL = "https://dropped.kr/snapshot/p/{}.json"
PATH = Path(os.getenv("CRAWLER_FILE_FEED", str(Path(__file__).resolve().parent / ".state" / "live-prices.json")))
CATEGORY_NAMES = {
    "digital": "디지털/컴퓨터", "mobile": "모바일/태블릿", "appliance": "가전", "living": "생활/주방",
    "food": "식품", "health": "건강/보충제", "fashion": "패션/의류", "beauty": "뷰티",
    "baby": "육아/유아", "sports": "스포츠/레저", "books": "도서/콘텐츠",
}


def iso(t: int) -> str:
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def empty() -> dict:
    return {"version": VERSION, "generatedAt": None, "products": {}, "deals": []}


def valid(data) -> bool:
    return isinstance(data, dict) and data.get("version") == VERSION and isinstance(data.get("products"), dict)


def load() -> dict:
    """공개된 마지막 파일과 실행 캐시 중 더 새로운 것."""
    import requests
    copies = []
    try:
        r = requests.get(FEED_URL, timeout=30)
        if r.ok:
            copies.append(r.json())
        elif r.status_code != 404:
            # 이전 이력을 못 읽은 채 새로 시작하면 쌓아 둔 이력을 덮어쓰게 된다.
            raise RuntimeError(f"previous feed HTTP {r.status_code}")
    except ValueError as e:
        raise RuntimeError("previous feed is not valid JSON") from e
    try:
        copies.append(json.loads(PATH.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        pass
    copies = [c for c in copies if valid(c)]
    return max(copies, key=lambda c: c.get("generatedAt") or "", default=empty())


def known_ids() -> dict[tuple[str, str], int]:
    """사이트가 이미 공개한 상품 번호(같은 판매 플랫폼·같은 상품명이 하나뿐일 때만)."""
    import requests
    try:
        products = requests.get(INDEX_URL, timeout=30).json()["products"]
    except Exception as e:
        print(f"[file_feed] 기존 상품 번호를 읽지 못함 → 새 번호 사용: {type(e).__name__}")
        return {}
    found: dict[tuple[str, str], int | None] = {}
    for pid, p in products.items():
        if int(pid) >= ID_BASE:
            continue
        key = (p["platform"], p["title"])
        found[key] = None if key in found else int(pid)
    return {k: v for k, v in found.items() if v}


def site_history(pid: int) -> list | None:
    """사이트가 공개 중인 그 상품의 과거 관측(날짜별 최저·마지막 가격). 실패하면 None(다음에 다시)."""
    import requests
    try:
        r = requests.get(HISTORY_URL.format(pid), timeout=15)
        if r.status_code == 404:
            return []
        r.raise_for_status()
        return [[int(t), int(p)] for t, p in r.json()["history"] if p > 0]
    except Exception:
        return None


def seed_histories(feed: dict, fetch=site_history) -> int:
    """기존 번호를 이어 쓰는 상품은 우리가 전에 관측한 이력을 한 번 이어 붙인다."""
    from concurrent.futures import ThreadPoolExecutor
    waiting = [p for p in feed["products"].values() if p["id"] < ID_BASE and not p.get("seeded")]
    added = 0
    with ThreadPoolExecutor(8) as pool:
        for p, old in zip(waiting, pool.map(lambda p: fetch(p["id"]), waiting)):
            if old is None:
                continue
            p["seeded"] = True
            first = p["history"][0][0] if p["history"] else float("inf")
            older = [h for h in old if h[0] < first]
            p["history"] = older + p["history"]
            added += bool(older)
    return added


def assign_id(key: str, used: set[int]) -> int:
    pid = ID_BASE + zlib.crc32(key.encode()) % ID_SPAN
    while pid in used:
        pid += 1
    return pid


def record(history: list, now: int, price: int) -> None:
    """같은 6시간 구간의 관측은 마지막 값으로 바꾼다."""
    if history and history[-1][0] // SLOT == now // SLOT:
        history[-1] = [now, price]
    else:
        history.append([now, price])


def update(feed: dict, raws: list, now: int, known: dict | None = None) -> dict:
    """관측 목록을 파일 상태에 더하고 노출할 딜을 다시 판정한다(네트워크 없음)."""
    known = known or {}
    products = feed["products"]
    by_key = {p["key"]: p for p in products.values()}
    used = {int(i) for i in products}
    previous = {d["product_id"]: d for d in feed.get("deals", [])}
    deals: dict[int, dict] = {}
    for raw in raws:
        quality, reasons = price_quality.validate_price(raw)
        if quality == "quarantined":
            continue
        if "invalid_reference_price" in reasons:
            raw = replace(raw, list_price=None)
        key = f"{raw.platform}:{raw.external_product_id}"
        title = db.normalize_title(raw.title)
        p = by_key.get(key)
        if p is None:
            pid = known.get((raw.platform, title))
            if not pid or pid in used:
                pid = assign_id(key, used)
            used.add(pid)
            p = by_key[key] = products[str(pid)] = {"id": pid, "key": key, "firstSeen": now, "history": []}
        history = [v for t, v in p["history"] if t // SLOT != now // SLOT]
        if price_quality.validate_price(raw, history)[0] == "quarantined":
            continue
        p.update({
            "platform": raw.platform, "title": title, "imageUrl": raw.image_url or "",
            "productUrl": raw.product_url, "affiliateUrl": raw.affiliate_url,
            "listPrice": raw.list_price or 0, "mallName": raw.mall_name, "shippingFee": raw.shipping_fee,
            "unitPrice": raw.unit_price, "categorySlug": raw.category_slug,
            "categoryName": CATEGORY_NAMES.get(raw.category_slug, "기타"), "lastSeen": now,
        })
        days = (now - p["history"][0][0]) / 86400 if p["history"] else 0
        verdict = detect.classify(raw.current_price, raw.list_price, history, days, raw.platform)
        record(p["history"], now, raw.current_price)
        curated = raw.curated and raw.current_price >= config.MIN_PRICE and not verdict.is_price_error
        if not (verdict.is_deal or curated):
            continue
        baseline = verdict.baseline_price if verdict.is_deal else None
        before = previous.get(p["id"])
        same = before and (before["baseline_price"] is None) == (baseline is None)
        deals[p["id"]] = {
            "deal_id": p["id"], "product_id": p["id"], "status": "active", "ended_at": None,
            "detected_at": before["detected_at"] if same else iso(now), "checked_at": iso(now),
            "current_price": raw.current_price, "list_price": raw.list_price, "baseline_price": baseline,
            "discount_vs_list": verdict.discount_vs_list,
            "discount_vs_avg": verdict.discount_vs_avg if verdict.is_deal else None,
            "is_lowest_ever": verdict.is_deal and verdict.is_lowest_ever,
            "is_price_error": verdict.is_deal and verdict.is_price_error,
        }
    seen = {p["id"] for p in products.values() if p.get("lastSeen") == now}
    for pid, d in previous.items():
        # 이번에 다시 보고도 딜이 아니면 내린다. 이번 수집에 없던 것만 잠시 유지한다.
        checked = datetime.fromisoformat(d["checked_at"].replace("Z", "+00:00")).timestamp()
        if pid not in deals and pid not in seen and now - checked <= DEAL_TTL:
            deals[pid] = d
    for pid in [k for k, p in products.items() if now - p.get("lastSeen", 0) > KEEP_UNSEEN]:
        del products[pid]
    for p in products.values():
        p["history"] = [h for h in p["history"] if now - h[0] <= KEEP_HISTORY]
    feed["deals"] = [d for pid, d in deals.items() if str(pid) in products]
    feed["generatedAt"] = iso(now)
    return feed


def run(sources: list) -> int:
    """수집해서 파일로 저장하고 관측한 상품 수를 돌려준다. 하나도 없으면 이전 파일을 그대로 둔다."""
    feed = load()
    raws: dict[tuple[str, str], object] = {}
    for src in sources:
        name = src.__name__.rsplit(".", 1)[-1]
        try:
            items = list(src.fetch())
        except Exception as e:
            print(f"[file_feed:{name}] 소스 실패: {type(e).__name__}: {e}")
            traceback.print_exc()
            continue
        print(f"[file_feed:{name}] {len(items)}건")
        for raw in items:
            raws.setdefault((raw.platform, raw.external_product_id), raw)
    if not raws:
        print("::warning::파일 수집 결과가 없어 이전 파일을 유지함")
        return 0
    now = int(time.time())
    known = known_ids()
    update(feed, list(raws.values()), now, known)
    if seeded := seed_histories(feed):
        print(f"[file_feed] 기존 이력을 이어 붙인 상품 {seeded}개")
        update(feed, list(raws.values()), now, known)
    PATH.parent.mkdir(parents=True, exist_ok=True)
    PATH.write_text(json.dumps(feed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    drops = sum(1 for d in feed["deals"] if d["baseline_price"] is not None)
    print(f"[file_feed] 상품 {len(feed['products'])}개, 하락 확인 {drops}개, 판매처 할인 {len(feed['deals']) - drops}개, {PATH.stat().st_size // 1024}KB")
    (PATH.parent / "publish-live-prices").write_text("1", encoding="utf-8")
    return len(raws)
