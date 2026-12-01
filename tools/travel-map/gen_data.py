#!/usr/bin/env python3
"""把 CSV/xlsx + 坐标缓存 汇总为前端可用的静态 JSON。

输出到 ../../../client/public/data/travel/ :
    destinations.json  目的地（655）
    festivals.json     节庆（545，含全国级，坐标为所属国家聚合中心）
    countries.json     国家聚合（气泡/侧栏用）
    name_map.json      中英国家名映射 + GeoJSON 命中情况

用法：
    python3 gen_data.py
"""
import json
import os
import re

import pandas as pd

BASE = os.path.dirname(os.path.abspath(__file__))
INPUT_DIR = os.path.join(BASE, "input")
OUT_DIR = os.path.abspath(os.path.join(BASE, "..", "..", "client", "public", "data", "travel"))
CACHE = json.load(open(os.path.join(BASE, "coords_cache.json"), encoding="utf-8"))
OVERRIDES_FILE = os.path.join(BASE, "overrides.json")
OVERRIDES = json.load(open(OVERRIDES_FILE, encoding="utf-8")) if os.path.exists(OVERRIDES_FILE) else {}

# 世界地图 GeoJSON（echarts v4 world.json）国家英文名集合，用于校验映射是否命中
WORLD_JSON = os.path.abspath(os.path.join(BASE, "..", "..", "client", "public", "data", "travel", "world.json"))
try:
    _wj = json.load(open(WORLD_JSON, encoding="utf-8"))
    WORLD_EN_NAMES = {str(f["properties"]["name"]) for f in _wj["features"]}
except Exception:
    WORLD_EN_NAMES = set()

# 中文国家 → 英文（用于地图 region name 与展示）
C2E = {
    "不丹": "Bhutan", "中国": "China", "丹麦": "Denmark", "乌兹别克斯坦": "Uzbekistan",
    "乌干达": "Uganda", "乌拉圭": "Uruguay", "亚美尼亚": "Armenia", "以色列": "Israel",
    "伊朗": "Iran", "佛得角": "Cape Verde", "俄罗斯": "Russia", "保加利亚": "Bulgaria",
    "克罗地亚": "Croatia", "冰岛": "Iceland", "加拿大": "Canada", "加纳": "Ghana",
    "匈牙利": "Hungary", "北马其顿": "Macedonia", "南非": "South Africa",
    "博茨瓦纳": "Botswana", "卡塔尔": "Qatar", "卢旺达": "Rwanda", "卢森堡": "Luxembourg",
    "印度": "India", "印度尼西亚": "Indonesia", "危地马拉": "Guatemala", "厄瓜多尔": "Ecuador",
    "古巴": "Cuba", "哈萨克斯坦": "Kazakhstan", "哥伦比亚": "Colombia", "哥斯达黎加": "Costa Rica",
    "土耳其": "Turkey", "坦桑尼亚": "Tanzania", "埃及": "Egypt", "埃塞俄比亚": "Ethiopia",
    "塞内加尔": "Senegal", "塞尔维亚": "Serbia", "塞浦路斯": "Cyprus", "塞舌尔": "Seychelles",
    "墨西哥": "Mexico", "多米尼加": "Dominican Rep.", "奥地利": "Austria",
    "尼日利亚": "Nigeria", "尼泊尔": "Nepal", "巴哈马": "Bahamas",
    "巴布亚新几内亚": "Papua New Guinea", "巴拉圭": "Paraguay", "巴拿马": "Panama",
    "巴西": "Brazil", "希腊": "Greece", "帕劳": "Palau", "德国": "Germany",
    "意大利": "Italy", "拉脱维亚": "Latvia", "挪威": "Norway", "捷克": "Czech Rep.",
    "摩洛哥": "Morocco", "文莱": "Brunei", "斐济": "Fiji", "斯洛伐克": "Slovakia",
    "斯洛文尼亚": "Slovenia", "斯里兰卡": "Sri Lanka", "新加坡": "Singapore",
    "新西兰": "New Zealand", "日本": "Japan", "智利": "Chile", "柬埔寨": "Cambodia",
    "格鲁吉亚": "Georgia", "比利时": "Belgium", "毛里求斯": "Mauritius",
    "沙特阿拉伯": "Saudi Arabia", "法国": "France", "法属波利尼西亚": "Fr. Polynesia",
    "波兰": "Poland", "波黑": "Bosnia and Herz.", "泰国": "Thailand",
    "津巴布韦": "Zimbabwe", "澳大利亚": "Australia", "爱尔兰": "Ireland", "爱沙尼亚": "Estonia",
    "牙买加": "Jamaica", "特立尼达和多巴哥": "Trinidad and Tobago", "玻利维亚": "Bolivia",
    "瑞典": "Sweden", "瑞士": "Switzerland", "瓦努阿图": "Vanuatu", "秘鲁": "Peru",
    "立陶宛": "Lithuania", "约旦": "Jordan", "纳米比亚": "Namibia", "缅甸": "Myanmar",
    "罗马尼亚": "Romania", "美国": "United States", "老挝": "Lao PDR",
    "肯尼亚": "Kenya", "芬兰": "Finland", "英国": "United Kingdom", "荷兰": "Netherlands",
    "菲律宾": "Philippines", "萨摩亚": "Samoa", "葡萄牙": "Portugal", "蒙古": "Mongolia",
    "西班牙": "Spain", "赞比亚": "Zambia", "越南": "Vietnam", "阿尔巴尼亚": "Albania",
    "阿曼": "Oman", "阿根廷": "Argentina", "阿联酋": "United Arab Emirates",
    "韩国": "Korea", "马尔代夫": "Maldives", "马来西亚": "Malaysia", "马耳他": "Malta",
    "马达加斯加": "Madagascar", "黑山": "Montenegro",
}

_extra_en_aliases = {"Czech Republic": "Czechia"}


def to_str(v):
    if pd.isna(v):
        return ""
    s = str(v).strip()
    return "" if s.lower() == "nan" else s


def split_tags(v):
    return [t.strip() for t in re.split(r"[、，,;/｜|]", to_str(v)) if t.strip()]


def parse_heat(v):
    return to_str(v).count("★")


def coord_for(country, city):
    key = f"{country}|{city}"
    if key in OVERRIDES and isinstance(OVERRIDES[key], list):
        return OVERRIDES[key], True
    c = CACHE.get(key)
    if not c:
        return None, False
    return (round(c["lat"], 5), round(c["lon"], 5)), bool(c.get("matched"))


def festival_months(row):
    """解析覆盖月份（检索用），如 '1月, 11月, 12月' 或 '6月' → [1,11,12]"""
    txt = to_str(row.get("覆盖月份（检索用）")) + to_str(row.get("月份"))
    nums = [int(m) for m in re.findall(r"(\d{1,2})\s*月", txt)]
    return sorted(set(nums))[:4]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    dest = pd.read_csv(os.path.join(INPUT_DIR, "全球旅游知识库_目的地总表.csv"))
    fest = pd.read_csv(os.path.join(INPUT_DIR, "全球旅游知识库_节庆日历.csv"))

    # 国家概览 / 不宜出行（来自 xlsx 的 06/07 sheet）
    overview = pd.read_excel(os.path.join(INPUT_DIR, "source.xlsx"), sheet_name="06_国家概览")
    avoid = pd.read_excel(os.path.join(INPUT_DIR, "source.xlsx"), sheet_name="07_不宜出行时段")

    # ---------- 目的地 ----------
    places = []
    no_coord = []
    low_coord = []
    for i, r in dest.iterrows():
        country, city = to_str(r["国家/地区"]), to_str(r["城市"])
        coords, matched = coord_for(country, city)
        if not coords:
            no_coord.append(f"{country}|{city}|{r['地点名称']}")
        elif not matched:
            low_coord.append(f"{country}|{city}|{r['地点名称']}")
        places.append({
            "id": f"p{i}",
            "continent": to_str(r["洲"]),
            "country": country,
            "countryEn": C2E.get(country, country),
            "city": city,
            "name": to_str(r["地点名称"]),
            "category": to_str(r["类别"]),
            "intro": to_str(r["一句话介绍"]),
            "tags": split_tags(r["风格标签"]),
            "best": to_str(r["最佳月份"]),
            "stay": to_str(r["建议停留"]),
            "festivalCount": int(r["本地节庆数"]) if pd.notna(r["本地节庆数"]) else 0,
            "topFest": [to_str(x) for x in str(r["代表节庆（前3）"]).split("、") if to_str(x)][:3] if to_str(r["代表节庆（前3）"]) else [],
            "avoidPeriod": to_str(r["避开时段"]),
            "avoidLevel": to_str(r["避开等级"]),
            "avoidReason": to_str(r["避开原因"]),
            "better": to_str(r["更好的时间"]),
            "lat": coords[0] if coords else None,
            "lon": coords[1] if coords else None,
        })

    # ---------- 节庆 ----------
    festivals = []
    for i, r in fest.iterrows():
        country, city = to_str(r["国家/地区"]), to_str(r["城市"])
        national = "全国" in city
        ccity = None if national else city
        coords, matched = coord_for(country, city if not national else country)
        # 全国级节庆 fallback 到国家聚合中心，由第二阶段（国家聚合后）补坐标
        festivals.append({
            "id": f"f{i}",
            "continent": to_str(r["洲"]),
            "country": country,
            "countryEn": C2E.get(country, country),
            "city": city,
            "national": national,
            "name": to_str(r["节庆名称"]),
            "type": to_str(r["类型"]),
            "month": to_str(r["月份"]),
            "timeText": to_str(r["具体时间"]),
            "intro": to_str(r["节庆简介"]),
            "tags": split_tags(r["风格标签"]),
            "heat": parse_heat(r["热度"]),
            "months": festival_months(r),
            "lat": None,
            "lon": None,
            "_key": f"{country}|{ccity or '__nat__'}",
        })

    # ---------- 国家聚合 ----------
    countries = []
    for ci, r in overview.iterrows():
        name = to_str(r["国家/地区"])
        rows = dest[dest["国家/地区"].astype(str) == name]
        frows = fest[fest["国家/地区"].astype(str) == name]
        lats, lons = [], []
        for _, rr in rows.iterrows():
            cc, _ = coord_for(name, to_str(rr["城市"]))
            if cc:
                lats.append(cc[0]); lons.append(cc[1])
        tagfreq = {}
        for _, rr in rows.iterrows():
            for t in split_tags(rr["风格标签"]):
                tagfreq[t] = tagfreq.get(t, 0) + 1
        top_tags = [t for t, _ in sorted(tagfreq.items(), key=lambda kv: -kv[1])][:6]
        # 代表节庆：城市级热度前 3 + 全国级节庆
        city_fest = []
        for _, fr in frows.iterrows():
            if "全国" in to_str(fr["城市"]):
                city_fest.append((to_str(fr["节庆名称"]), parse_heat(fr["热度"]), to_str(fr["月份"]), "全国"))
            else:
                city_fest.append((to_str(fr["节庆名称"]), parse_heat(fr["热度"]), to_str(fr["月份"]), to_str(fr["城市"])))
        city_fest.sort(key=lambda x: (-x[1], x[0]))
        aw = avoid[avoid["国家/地区"].astype(str) == name]
        countries.append({
            "id": f"c{ci}",
            "continent": to_str(r["洲"]),
            "name": name,
            "nameEn": C2E.get(name, name),
            "placeCount": len(rows),
            "festivalCount": len(frows),
            "cityCount": rows["城市"].nunique(),
            "cities": sorted(rows["城市"].astype(str).unique().tolist()),
            "topTags": top_tags,
            "topFestivals": [{"name": x[0], "heat": x[1], "month": x[2], "where": x[3]} for x in city_fest[:5]],
            "bestSeason": to_str(r["最佳旅行季节"]),
            "highlights": to_str(r["亮点关键词（按标签词频）"]),
            "avoidNotes": to_str(r["需避开时段"]),
            "note": to_str(r["实用备注"]),
            "warnings": [
                {"scope": to_str(w["适用城市/范围"]), "period": to_str(w["避开月份"]),
                 "level": to_str(w["警示等级"]), "reason": to_str(w["为什么不建议（原因）"]),
                 "better": to_str(w["更好的时间"])}
                for _, w in aw.iterrows()
            ],
            "lat": round(sum(lats) / len(lats), 4) if lats else None,
            "lon": round(sum(lons) / len(lons), 4) if lons else None,
        })
    country_center = {c["name"]: (c["lat"], c["lon"]) for c in countries}

    # 无坐标的目的地：回退到国家聚合中心（标记为近似坐标）
    approx = 0
    for p in places:
        if p["lat"] is None:
            cc = country_center.get(p["country"])
            if cc and cc[0] is not None:
                p["lat"], p["lon"] = cc[0], cc[1]
                p["approx"] = True
                approx += 1
            else:
                p["approx"] = False
        else:
            p["approx"] = False

    # 补全国节庆坐标：国家中心
    for f in festivals:
        if f["national"]:
            cc = country_center.get(f["country"])
            if cc and cc[0] is not None:
                f["lat"], f["lon"] = cc[0], cc[1]
        else:
            key = f"{f['country']}|{f['city']}"
            ov = OVERRIDES.get(key)
            c = ov if isinstance(ov, list) else CACHE.get(key)
            if c:
                f["lat"], f["lon"] = (round(c[0], 5), round(c[1], 5)) if isinstance(ov, list) else (round(c["lat"], 5), round(c["lon"], 5))
            else:
                # 该城市不在目的地表，退而求其次用国家中心
                cc = country_center.get(f["country"])
                if cc and cc[0] is not None:
                    f["lat"], f["lon"] = cc[0], cc[1]

    # 清理内部字段
    for f in festivals:
        f.pop("_key", None)
    national_none = sum(1 for f in festivals if f["lat"] is None)

    json.dump(places, open(os.path.join(OUT_DIR, "destinations.json"), "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(festivals, open(os.path.join(OUT_DIR, "festivals.json"), "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(countries, open(os.path.join(OUT_DIR, "countries.json"), "w", encoding="utf-8"), ensure_ascii=False)
    name_map = [{"zh": c, "en": e, "inGeo": (e in WORLD_EN_NAMES or C2E[c] in WORLD_EN_NAMES or _extra_en_aliases.get(e, e) in WORLD_EN_NAMES)} for c, e in C2E.items()]
    json.dump(name_map, open(os.path.join(OUT_DIR, "name_map.json"), "w", encoding="utf-8"), ensure_ascii=False)

    countries_in_data = sorted(set(dest["国家/地区"].astype(str)) | set(fest["国家/地区"].astype(str)))
    not_mapped = [c for c in countries_in_data if c not in C2E]
    report = {
        "places": len(places),
        "places_no_coord": len(no_coord),
        "places_approx": approx,
        "places_low": len(low_coord),
        "festivals": len(festivals),
        "festivals_no_coord": national_none,
        "countries": len(countries),
        "dataset_countries_not_mapped": not_mapped,
        "no_coord_sample": no_coord[:15],
        "low_sample": low_coord[:15],
    }
    json.dump(report, open(os.path.join(OUT_DIR, "_report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(report, ensure_ascii=False, indent=1))
    missing_in_geo = [m for m in name_map if not m["inGeo"]]
    print("GeoJSON 未命中的国家映射:", [m["en"] for m in missing_in_geo])


if __name__ == "__main__":
    main()
