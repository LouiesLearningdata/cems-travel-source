#!/usr/bin/env python3
"""全球旅游知识库 → 城市坐标地理编码（基于 OSM Nominatim，公开服务）。

流程：
1. 读取 input/ 下的目的地/节庆 CSV，得到需要坐标的唯一 key（国家|城市）。
2. 依次构造候选查询（中文城市 + 英文片段 + 国家），逐条调用 Nominatim。
3. 用"国家出现在地址里"作为主校验，命中即存坐标；否则取 top 结果并标记 low=1。
4. 结果写入 coords_cache.json；支持断点续跑（已成功的 key 直接跳过）。

用法：
    python3 geocode.py [--sleep 1.15] [--limit-keys N]
"""
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import pandas as pd

BASE = os.path.dirname(os.path.abspath(__file__))
INPUT_DIR = os.path.join(BASE, "input")
CACHE_FILE = os.path.join(BASE, "coords_cache.json")
REPORT_MISS = os.path.join(BASE, "_qa_missing.json")
REPORT_LOW = os.path.join(BASE, "_qa_low.json")

# 中文国家 → { geo: GeoJSON 英文名, en: 标准英文名 }
_country_file = os.path.join(BASE, "country_names.json")
COUNTRY = json.load(open(_country_file, encoding="utf-8")) if os.path.exists(_country_file) else {}

UA = "TravelMap-Geocoder/1.0 (johnchen.dev; build tooling for travel knowledge base)"
UA_PHOTON = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) travel-map-geocoder"
SLEEP = float(sys.argv[sys.argv.index("--sleep") + 1]) if "--sleep" in sys.argv else 1.15
LIMIT_KEYS = int(sys.argv[sys.argv.index("--limit-keys") + 1]) if "--limit-keys" in sys.argv else 0
PHOTON_ONLY = "--photon-only" in sys.argv

LATIN_TOKEN = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ][A-Za-zÀ-ÖØ-öø-ÿĀ-ſ]+")


def norm(s: str) -> str:
    """去掉国家名中的行政区划后缀，便于模糊匹配。"""
    if not isinstance(s, str):
        return ""
    s = s.strip()
    for suf in ("（中国香港）", "(中国香港)", "特别行政区", "王国", "共和国", "联邦", "地区", "王國", "共和國", "聯邦"):
        s = s.replace(suf, "")
    return s.strip()


def country_match(country_zh: str, address: dict) -> bool:
    if not address:
        return False
    cand = " ".join(
        str(address.get(k) or "") for k in ("country", "country_code", "state")
    )
    c = norm(country_zh)
    if not c:
        return True  # 空国家不校验
    for a in (address.get("country") or "", address.get("state") or ""):
        a = str(a)
        if not a:
            continue
        na = norm(a)
        # 香港/澳门/西藏等嵌套在"中国"下
        for sub in ("香港", "澳门", "澳門"):
            if sub in country_zh and sub in a:
                return True
        for sub in ("西藏", "新疆", "广西", "内蒙古", "宁夏"):
            if sub in c and sub in a:
                return True
        if na and (c in na or na in c):
            return True
    return False


def latin_hint(place_name: str) -> str:
    """从地点名称里抽出英文片段辅助消歧（最多 3 个词，如 New Orleans / Paro）。"""
    if not isinstance(place_name, str):
        return ""
    for seg in re.split(r"[&/｜|·•]", place_name):
        toks = [
            t
            for t in re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ][A-Za-zÀ-ÖØ-öø-ÿĀ-ſ]+", seg)
            if t.upper() not in {"THE", "AND"}
        ]
        if toks:
            return " ".join(toks[:3])
    return ""


def request_geo(query: str, limit: int = 5, _tries: int = 0):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": query, "format": "json", "limit": limit, "accept-language": "zh-CN,en"}
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        # 429 不重试（避免撞限流），交由主循环统一降级
        if e.code == 429:
            raise
        if _tries < 3:
            time.sleep(4 + _tries * 5 + random.random() * 2)
            return request_geo(query, limit, _tries + 1)
        raise
    except Exception:
        if _tries < 2:
            time.sleep(6 + random.random() * 3)
            return request_geo(query, limit, _tries + 1)
        raise


def request_photon(q: str, country_zh: str = "", lang: str = "default"):
    """Photon(Komoot, OSM 数据)：英文线索兜底，必须落在目标国家才采纳。"""
    params = {"q": q, "limit": 5}
    if lang != "default":
        params["lang"] = lang
    url = "https://photon.komoot.io/api/?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA_PHOTON})
    with urllib.request.urlopen(req, timeout=25) as r:
        data = json.load(r)
    feats = data.get("features") or []
    for f in feats:
        props = f.get("properties") or {}
        val = props.get("osm_value") or ""
        geom = f.get("geometry") or {}
        if geom.get("type") != "Point" or val in ("continent", "country"):
            continue
        if country_zh and not photon_country_ok(country_zh, props):
            continue
        lon, lat = geom["coordinates"]
        return {
            "lat": float(lat),
            "lon": float(lon),
            "display": f"{props.get('name','')} {props.get('country','')}".strip(),
            "query": q,
            "matched": False,
            "src": "photon",
        }
    return None


def photon_country_ok(country_zh: str, props: dict) -> bool:
    """结果国家名需与目标国家一致（避免 Mykonos->Colombia 这类误匹配）。"""
    info = COUNTRY.get(country_zh)
    if not info:
        return True  # 未映射国家不做校验
    expected = (info.get("en") or "").lower()
    actual = str(props.get("country") or "").lower()
    if not expected or not actual:
        return True
    a = actual.strip()
    e = expected.strip()
    if a == e or a in e or e in a:
        return True
    # 属地/别名：如法属波利尼西亚在 OSM 中归属 France
    for alt in (info.get("alt") or []):
        if alt.lower() == a or alt.lower() in a or a in alt.lower():
            return True
    # 前缀兜底：Czechia / Czech Republic
    return a[:6] == e[:6] and len(a) >= 5


def pick(rows, country_zh):
    if not rows:
        return None, False
    for r in rows:
        addr = r.get("address") or {}
        if country_match(country_zh, addr):
            return r, True
    return rows[0], False


def build_attempts(city_zh: str, country_zh: str, hint: str) -> list:
    """候选查询，按优先级排列。"""
    if not isinstance(city_zh, str):
        city_zh = ""
    city_zh = city_zh.strip()
    attempts = []
    if hint:
        attempts.append(f"{city_zh} {hint} {country_zh}")
    if city_zh:
        attempts.append(f"{city_zh} {country_zh}")
    if hint:
        attempts.append(f"{hint} {country_zh}")
    if city_zh:
        attempts.append(city_zh)
    if hint:
        attempts.append(hint)
    # 去重
    out = []
    for a in attempts:
        a = re.sub(r"\s+", " ", a).strip()
        if a and a not in out:
            out.append(a)
    return out


def main():
    d = pd.read_csv(os.path.join(INPUT_DIR, "全球旅游知识库_目的地总表.csv"))
    f = pd.read_csv(os.path.join(INPUT_DIR, "全球旅游知识库_节庆日历.csv"))

    keys = set()
    hint_of: dict = {}

    def add_hint(key: str, raw: str):
        h = latin_hint(raw or "")
        if not h:
            return
        arr = hint_of.setdefault(key, [])
        if h not in arr and len(arr) < 4:
            arr.append(h)

    for _, row in d.iterrows():
        key = f"{row['国家/地区']}|{row['城市']}"
        keys.add(key)
        add_hint(key, row.get("地点名称") or "")
        add_hint(key, row.get("一句话介绍") or "")
    fc = f[~f["城市"].astype(str).str.contains("全国")]
    for _, row in fc.iterrows():
        key = f"{row['国家/地区']}|{row['城市']}"
        keys.add(key)
        add_hint(key, row.get("节庆名称") or "")
        add_hint(key, row.get("城市") or "")

    if os.path.exists(CACHE_FILE):
        cache = json.load(open(CACHE_FILE, encoding="utf-8"))
    else:
        cache = {}
    cache = {k: v for k, v in cache.items()}  # 保留历史

    todo = [k for k in sorted(keys) if k not in cache]
    if LIMIT_KEYS:
        todo = todo[:LIMIT_KEYS]
    print(f"[geocode] 唯一 key {len(keys)}，待处理 {len(todo)}，sleep={SLEEP}s", flush=True)

    missing, low = [], []
    nom_block_streak = 0
    t0 = time.time()
    for i, key in enumerate(todo, 1):
        country_zh, city_zh = key.split("|", 1)
        hints = hint_of.get(key) or []
        hint = hints[0] if hints else ""
        got = False
        blocked = False
        if not PHOTON_ONLY:
            for q in build_attempts(city_zh, country_zh, hint):
                try:
                    rows = request_geo(q)
                    r, matched = pick(rows, country_zh)
                    if r:
                        cache[key] = {
                            "lat": float(r["lat"]),
                            "lon": float(r["lon"]),
                            "display": (r.get("display_name") or "")[:120],
                            "query": q,
                            "matched": matched,
                            "src": "nominatim",
                        }
                        if not matched:
                            low.append(key)
                        got = True
                        break
                except urllib.error.HTTPError as e:
                    if e.code == 429:
                        blocked = True
                        break  # 限流中：跳过本 key 的 Nominatim，走兜底/稍后补跑
                    print(f"  [{i}/{len(todo)}] {key} query '{q}' HTTP {e.code}", flush=True)
                except Exception as ex:
                    print(f"  [{i}/{len(todo)}] {key} query '{q}' ERROR {ex}", flush=True)
        # 英文线索走 Photon 兜底（Nominatim 限流时也能推进）
        if not got and hints:
            en = (COUNTRY.get(country_zh) or {}).get("en") or ""
            for h in hints:
                # 依次尝试：本地名+国名 → 英文名+国名 → 仅线索词（覆盖 Praha/Český 等情况）
                combos: list = []
                if en:
                    combos += [(f"{h} {en}", "default"), (f"{h} {en}", "en")]
                combos += [(h, "default"), (h, "en")]
                try:
                    ph = None
                    for q, lang in combos:
                        ph = request_photon(q, country_zh, lang)
                        if ph:
                            break
                    if ph:
                        cache[key] = ph
                        low.append(key)
                        got = True
                        break
                except Exception as ex:
                    print(f"  [{i}/{len(todo)}] {key} photon ERROR {ex}", flush=True)
        if not got:
            missing.append(key)
            if i % 10 == 0 or i > len(todo) - 20:
                print(f"  [{i}/{len(todo)}] ✗ 未解析 {key}（hint={hint}）", flush=True)
        else:
            nom_block_streak = 0
        if blocked:
            nom_block_streak += 1
            if nom_block_streak % 8 == 0:
                print(f"[geocode] Nominatim 连续 {nom_block_streak} 次 429，冷却 120s…", flush=True)
                time.sleep(120)
        elif i % 25 == 0:
            el = time.time() - t0
            print(f"  [{i}/{len(todo)}] 已处理，耗时 {el:.0f}s，low={len(low)}", flush=True)
        # 落盘节流：每 25 个保存一次，避免中途崩溃丢进度
        if i % 25 == 0:
            json.dump(cache, open(CACHE_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        time.sleep(SLEEP)

    json.dump(cache, open(CACHE_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"missing": missing}, open(REPORT_MISS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump({"low": low}, open(REPORT_LOW, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"[geocode] 完成：cache={len(cache)}，missing={len(missing)}，low={len(low)}，共耗时 {time.time()-t0:.0f}s", flush=True)
    if missing:
        print("missing:", missing, flush=True)


if __name__ == "__main__":
    main()
