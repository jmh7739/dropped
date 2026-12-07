"""Fetch approved public-data APIs outside the Sites runtime.

Only selected public metadata is committed. The service key stays in the
GitHub Actions secret and is never written to files or error messages.
"""

from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import json
import os
import sys
import time
import xml.etree.ElementTree as ET


OUT = Path(__file__).resolve().parent.parent / 'marketbot-data' / 'public-feed.json'
KEY = os.environ.get('PUBLIC_DATA_SERVICE_KEY', '').strip()
KST = timezone(timedelta(hours=9))
COMPANIES = ['삼성전자', 'SK하이닉스', 'NAVER', '카카오', '현대자동차', 'LG전자']


def request(path, params, key_name='serviceKey'):
    query = urlencode({key_name: KEY, **params})
    req = Request('https://apis.data.go.kr/' + path + '?' + query,
                  headers={'User-Agent': 'MarketBot/1.0', 'Accept': 'application/json, application/xml, text/xml'})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=30) as response:
                body = response.read(3_000_000)
            break
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise
        except (URLError, TimeoutError, ConnectionError, HTTPException):
            if attempt == 2:
                raise
        time.sleep(1 + attempt * 2)
    if b'SERVICE_KEY_IS_NOT_REGISTERED_ERROR' in body or b'SERVICE_ACCESS_DENIED_ERROR' in body:
        raise ValueError('API authorization failed')
    return body


def items(data):
    # Newer data.go.kr gateway APIs return a top-level `data` array rather
    # than the older response.body.items.item envelope.
    if isinstance(data.get('data'), list):
        return data['data']
    envelope = data.get('response', data)
    header = envelope.get('header', {})
    if str(header.get('resultCode', '00')) not in ('0', '00', '0000'):
        raise ValueError('API result code ' + str(header.get('resultCode')))
    value = envelope.get('body', {}).get('items', {})
    value = value.get('item', []) if isinstance(value, dict) else value
    return value if isinstance(value, list) else [value] if isinstance(value, dict) else []


def select(row, names):
    return {name: row.get(name) for name in names if row.get(name) is not None}


def exams():
    output = []
    received = 0
    for year in (datetime.now(KST).year, datetime.now(KST).year + 1):
        for page in range(1, 21):
            data = json.loads(request('B490007/qualExamSchd/getQualExamSchdList', {
                'numOfRows': '50', 'pageNo': str(page), 'dataFormat': 'json',
                'implYy': str(year), 'qualgbCd': 'T'}))
            rows = items(data)
            received += len(rows)
            output.extend(select(row, ('implYy', 'implSeq', 'qualgbCd', 'qualgbNm', 'description',
                'docRegStartDt', 'docRegEndDt', 'docExamStartDt', 'docExamEndDt', 'docPassDt',
                'pracRegStartDt', 'pracRegEndDt', 'pracExamStartDt', 'pracExamEndDt', 'pracPassDt'))
                for row in rows)
            if len(rows) < 50:
                break
    if not output:
        raise ValueError('empty exam response (rows=' + str(received) + ')')
    return output


def ott():
    output = []
    since = (datetime.now(KST) - timedelta(days=14)).strftime('%Y%m%d')
    for page in range(1, 4):
        root = ET.fromstring(request('B551008/irating_v1/ir_search', {
            'pageNo': str(page), 'numOfRows': '100', 'stDate': since}))
        code = root.findtext('.//resultCode')
        if code and code not in ('00', '0000'):
            raise ValueError('OTT result code ' + code)
        rows = root.findall('.//item')
        output.extend({key: row.findtext(key) for key in
            ('wrksNm', 'rtNo', 'corpNm', 'grdNm', 'rtYmd', 'srvcPvsnYmd', 'vidKndNm', 'ntnNm')
            if row.findtext(key)} for row in rows)
        if len(rows) < 100:
            break
    if not output:
        raise ValueError('empty OTT response')
    return output


def market_prices():
    today = datetime.now(KST)
    category, item = [('100', '111'), ('200', '211'), ('400', '411')][today.toordinal() % 3]
    rows = []
    # The API returns the window oldest-first, so a single 100-row page only
    # ever held the first one or two survey days. Read every page, then keep
    # the most recent survey date so the page shows current reference prices.
    for page in range(1, 21):
        data = json.loads(request('B552845/perDay/price', {
            'pageNo': str(page), 'numOfRows': '100',
            'cond[exmn_ymd::GTE]': (today - timedelta(days=7)).strftime('%Y%m%d'),
            'cond[exmn_ymd::LTE]': today.strftime('%Y%m%d'),
            'cond[ctgry_cd::EQ]': category, 'cond[item_cd::EQ]': item,
            'returnType': 'JSON'}))
        received = items(data)
        rows.extend(select(row, ('exmn_ymd', 'item_nm', 'exmn_dd_prc', 'exmn_dd_cnvs_prc',
            'se_cd', 'se_nm', 'ctgry_nm', 'item_cd', 'vrty_cd', 'vrty_nm', 'grd_cd',
            'grd_nm', 'mrkt_cd', 'mrkt_nm', 'unit', 'unit_sz')) for row in received)
        if len(received) < 100:
            break
    else:
        raise ValueError('market price response exceeded page limit')
    dated = [row for row in rows if str(row.get('exmn_ymd', '')).isdigit()]
    if not dated:
        raise ValueError('empty market price response')
    latest = max(str(row['exmn_ymd']) for row in dated)
    return [row for row in dated if str(row['exmn_ymd']) == latest]


def tourism():
    """Small official TourAPI sample for the TripMarket relay."""
    today = datetime.now(KST).strftime('%Y%m%d')
    requests = [('searchFestival2', {'eventStartDate': today}, 'travel_event', '축제·행사'),
                ('areaBasedList2', {'contentTypeId': '39', 'areaCode': '1'}, 'travel_place', '음식점'),
                ('areaBasedList2', {'contentTypeId': '39', 'areaCode': '6'}, 'travel_place', '음식점'),
                ('areaBasedList2', {'contentTypeId': '12', 'areaCode': '1'}, 'travel_place', '관광지'),
                ('areaBasedList2', {'contentTypeId': '12', 'areaCode': '6'}, 'travel_place', '관광지'),
                ('areaBasedList2', {'contentTypeId': '12', 'areaCode': '39'}, 'travel_place', '관광지')]
    output = []
    for method, extra, kind, category in requests:
        data = json.loads(request('B551011/KorService2/' + method, {
            'MobileOS': 'ETC', 'MobileApp': 'MarketOps', '_type': 'json',
            'numOfRows': '30', 'pageNo': '1', 'arrange': 'A', **extra}))
        for row in items(data):
            if row.get('contentid') and row.get('title'):
                output.append({'kind': kind, 'category': category, **select(row, ('contentid', 'title', 'addr1',
                    'mapx', 'mapy', 'eventstartdate', 'eventenddate', 'modifiedtime'))})
    if not output:
        raise ValueError('empty tourism response')
    return output


def companies():
    output = []
    received = 0
    def company_key(value):
        return str(value or '').replace(' ', '').replace('(주)', '').replace('㈜', '').replace('주식회사', '').lower()
    for name in COMPANIES:
        data = json.loads(request('1160100/service/GetCorpBasicInfoService_V2/getCorpOutline_V2', {
            'pageNo': '1', 'numOfRows': '50', 'resultType': 'json', 'corpNm': name}, key_name='ServiceKey'))
        rows = items(data)
        received += len(rows)
        output.extend(select(row, ('corpNm', 'crno', 'sicNm', 'enpMainBizNm',
            'enpEmpeCnt', 'enpEstbDt', 'fssCorpChgDtm')) for row in rows
            if company_key(row.get('corpNm')) == company_key(name))
    if not output:
        raise ValueError('empty company response (provider rows=' + str(received) + ')')
    latest = {}
    for row in sorted(output, key=lambda item: str(item.get('fssCorpChgDtm', '')), reverse=True):
        if row.get('crno') and row.get('corpNm'):
            latest.setdefault(company_key(row['corpNm']), row)
    return list(latest.values())


def disclosures(company_rows):
    output = []
    cutoff = (datetime.now(KST) - timedelta(days=730)).strftime('%Y%m%d')
    for company in company_rows:
        crno = str(company.get('crno', ''))
        if not crno:
            continue
        data = json.loads(request('1160100/service/GetDiscInfoService_V2/getDiviDiscInfo_V2', {
            'pageNo': '1', 'numOfRows': '100', 'resultType': 'json', 'crno': crno}))
        output.extend(select(row, ('crno', 'basDt', 'crtmCashTdvdAmt', 'crtmStckTdvdAmt'))
            for row in items(data) if str(row.get('crno', '')) == crno
            and str(row.get('basDt', '')).replace('-', '') >= cutoff)
    return output


def main():
    previous = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    current = dict(previous)
    failures = []
    functions = {'exams': exams, 'ott': ott, 'marketPrices': market_prices,
                 'companies': companies, 'tourism': tourism}
    for name, fetcher in functions.items():
        try:
            if not KEY:
                raise ValueError('API key missing')
            rows = fetcher()
            current[name] = {'checkedAt': datetime.now(timezone.utc).isoformat(), 'items': rows}
            print(name + ': ' + str(len(rows)) + ' verified records')
        except Exception as exc:
            failures.append(name)
            detail = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
            print(name + ': refresh failed (' + detail + '); previous snapshot kept')
    if 'companies' in current and current['companies'].get('items') and 'companies' not in failures:
        try:
            rows = disclosures(current['companies']['items'])
            current['disclosures'] = {'checkedAt': datetime.now(timezone.utc).isoformat(), 'items': rows}
            print('disclosures: ' + str(len(rows)) + ' verified records')
        except Exception as exc:
            failures.append('disclosures')
            detail = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
            print('disclosures: refresh failed (' + detail + '); previous snapshot kept')
    else:
        failures.append('disclosures')
        print('disclosures: refresh skipped because current company data is unavailable')
    current['_collection'] = {'checkedAt': datetime.now(timezone.utc).isoformat(),
                              'status': 'partial' if failures else 'complete',
                              'failed': failures}
    if current != previous:
        OUT.parent.mkdir(exist_ok=True)
        OUT.write_text(json.dumps(current, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    if failures:
        print('Public data refresh incomplete: ' + ', '.join(failures))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
