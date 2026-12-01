#!/usr/bin/env python3
"""格劳宾登（Graubünden）山区度假区 / 徒步路线采集脚本。

数据源：格劳宾登州官方旅游局 graubuenden.ch 的 tour 详情页（服务端渲染 HTML）。
产出：原始抓取结果 JSON（供人工核对后入库）。

用法：
    python3 tools/harvest_grisons.py -o /tmp/grisons_raw.json
"""
import argparse
import concurrent.futures as cf
import html
import json
import re
import sys
import time
import urllib.request
from typing import Any, Dict, List, Optional

BASE = "https://www.graubuenden.ch/en/tours/"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"

# 度假区 -> 官方 tour slug 列表（人工精选的代表路线）
RESORTS: Dict[str, List[str]] = {
    "pizol": [
        "5-seen-wanderung-pizol",
        "pizol-panoramaweg",
        "2-lake-hike-pizol",
    ],
    "brambruesch": [
        "brambruesch-kanzeli-pleasure-hike",
        "dreibundenstein-circular-hike-brambruesch",
    ],
    "corviglia": [
        "piz-nair-corviglia-chantarella",
        "corviglia-silvaplana-st-moritz",
        "celerina-marguns-corviglia-lej-marsch-lej-da-staz-celerina",
    ],
    "corvatsch": [
        "corvatsch-murtel-fuorcla-surlej",
        "corvatsch-lake-trail",
        "corvatsch-hahnensee-stmoritz",
    ],
    "diavolezza": [
        "diavolezza-munt-pers",
        "diavolezza-lej-da-diavolezza",
        "diavolezza-sass-queder",
    ],
    "muottas-muragl": [
        "panoramic-route-muottas-muragl",
        "philosophenweg-muottas-muragl",
        "muottas-muragl-segantini-hut-pontresina",
    ],
    "oberalp-sedrun": [
        "zur-rheinquelle-oberalppass-tomasee",
        "oberalp-sedrun-trail",
        "valley-hike-oberalp-pass-sedrun-disentis",
    ],
    "viamala": [
        "viamala-gorge-route",
        "thusis-veia-traversina-viamala-visitor-center",
        "viamala-discovery-route",
    ],
    "davos-klosters": [
        "high-altitude-trail-davos-klosters",
        "panorama-route-gotschnagrat-davos-platz",
        "davos-monstein-zugen-gorge-davos-wiesen",
        "4-lake-hike-klosters",
    ],
    "arosa": [
        "autumn-hike-arosa-three-lakes-route",
        "arosa-ramozhutte-alplisee-arosa",
        "5401-lenzerheide-arosa-central-grisons-panorama-trail-stage-1",
    ],
    "lenzerheide": [
        "lenzerheide-creusen-scalottas",
        "heidi-gigi-trail-lenzerheide",
        "waterfall-lenzerheide",
    ],
    "flims-laax": [
        "caumasee-circular-hike-flims-caumasee-conn-flims",
        "upper-high-path-flims-foppa-scheia-fidaz-flims-1f",
        "trutg-dil-flem-circular-route-2-flims-cable-cars-punt-da-max-flims-cable-cars",
    ],
    "scuol": [
        "scuol-brentsch-nairs-cuturaplana-circular-route",
        "scuol-tuffarolas-circular-route",
        "motta-naluns-ftan-scuol-barrier-free-swisstrack",
    ],
    "samnaun": [
        "samnaun-compatsch-alp-bella-alp-trida-circular-route",
        "samnaun-dorf-stammerjoch-circular-route",
        "alpine-terrain-and-suspension-bridges-samnaun-val-sinestra",
    ],
    "vals": [
        "panoramaweg-gadastatt-zervreila",
        "circular-hike-vals-gadastatt-stafelti-hangelahutte-vals",
        "national-park-piz-quattervals",
    ],
    "safiental": [
        "safiental-rock-tunnel-route",
        "safien-valley-rock-tunnels-and-rhine-gorge",
        "sagenweg-safiental",
    ],
    "pontresina": [
        "pontresina-morteratsch-pontresina",
        "pontresina-val-roseg-pontresina-0",
        "alp-languard-paradis-hut-pontresina",
    ],
    "albula-filisur": [
        "wiesner-viaduct-filisur",
        "schmelzboden-zugenschlucht-filisur",
        "preda-palpuogna-lake-lai-da-palpuogna",
    ],
}


def fetch(url: str, timeout: int = 30, retries: int = 2) -> Optional[str]:
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", errors="ignore")
        except Exception as exc:  # noqa: BLE001
            if attempt == retries:
                print(f"[warn] fetch failed {url}: {exc}", file=sys.stderr)
                return None
            time.sleep(1.5 * (attempt + 1))
    return None


def strip_tags(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s).replace("\u2009", " ").replace("\u00a0", " ")
    return re.sub(r"\s+", " ", s).strip()


def grab(pattern: str, h: str, group: int = 1) -> Optional[str]:
    m = re.search(pattern, h, re.S)
    return strip_tags(m.group(group)) if m else None


def parse_number(raw: Optional[str]) -> Optional[float]:
    if not raw:
        return None
    m = re.search(r"(-?\d+(?:[.,]\d+)?)", raw)
    if not m:
        return None
    return float(m.group(1).replace(",", "."))


def parse_duration(raw: Optional[str]) -> Optional[float]:
    """'3:50 h' -> 3.83；'1:30 h' -> 1.5"""
    if not raw:
        return None
    m = re.search(r"(\d+):(\d{2})", raw)
    if m:
        return round(int(m.group(1)) + int(m.group(2)) / 60, 2)
    return parse_number(raw)


def parse_ratings(h: str) -> Dict[str, Optional[int]]:
    """解析 Technique / Fitness 的 1-6 级评分（统计高亮点数量）。"""
    out: Dict[str, Optional[int]] = {}
    for m in re.finditer(r'class="c-rating"><div class="c-rating__label">\s*([A-Za-z]+)', h):
        label = m.group(1).lower()
        chunk = h[m.start(): m.start() + 1600]
        out[label] = chunk.count("c-rating__icon--highlighted")
    return {"technique": out.get("technique"), "fitness": out.get("fitness")}


def parse_track_files(h: str) -> Dict[str, Optional[str]]:
    gpx = re.search(r'href="(//[^"]+\.gpx)"', h)
    kml = re.search(r'href="(//[^"]+\.kml)"', h)
    return {
        "gpx": ("https:" + gpx.group(1)) if gpx else None,
        "kml": ("https:" + kml.group(1)) if kml else None,
    }


def parse_tour(slug: str) -> Dict[str, Any]:
    url = BASE + slug
    h = fetch(url)
    if not h:
        return {"slug": slug, "url": url, "error": "fetch_failed"}

    specs = [strip_tags(x) for x in re.findall(r'c-spec__text">(.*?)</span>', h)]
    # specs 顺序大致为：长度 / 时长 / 上升 / 下降 / 最高点 / 最低点
    length = next((s for s in specs if re.search(r"km", s)), None)
    duration = next((s for s in specs if re.search(r"\bh\b|:\d{2}", s)), None)
    elev = [s for s in specs if re.search(r"mhd", s)]
    highest = next((s for s in specs if "Highest Point" in s), None)
    lowest = next((s for s in specs if "Lowest Point" in s), None)

    coords = re.search(r"(-?\d{1,2}\.\d{4,}),\s*(\d{1,2}\.\d{4,})", h)
    ratings = parse_ratings(h)
    status = re.search(r"m-specs__status--is-(\w+)", h)
    difficulty = re.search(r'c-difficulty__text">(.*?)<', h)

    desc = grab(r'<div class="c-text[^"]*">(.*?)</div>\s*</div>', h)
    if not desc:
        desc = grab(r'id="section-description".*?<p>(.*?)</p>', h)

    return {
        "slug": slug,
        "url": url,
        "titleEn": grab(r"<h1[^>]*>(.*?)</h1>", h),
        "status": status.group(1) if status else None,
        "difficultyEn": strip_tags(difficulty.group(1)) if difficulty else None,
        "distanceKm": parse_number(length),
        "durationHours": parse_duration(duration),
        "elevationGainM": parse_number(elev[0]) if len(elev) > 0 else None,
        "elevationLossM": parse_number(elev[1]) if len(elev) > 1 else None,
        "highestPointM": parse_number(highest),
        "lowestPointM": parse_number(lowest),
        "technique": ratings.get("technique"),
        "fitness": ratings.get("fitness"),
        "startLat": float(coords.group(1)) if coords else None,
        "startLon": float(coords.group(2)) if coords else None,
        "descEn": (desc or "")[:900],
        "track": parse_track_files(h),
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--out", default="/tmp/grisons_raw.json")
    ap.add_argument("--resort", default=None, help="只采集指定度假区 id")
    args = ap.parse_args()

    resorts = RESORTS if not args.resort else {args.resort: RESORTS[args.resort]}
    jobs = [(rid, slug) for rid, slugs in resorts.items() for slug in slugs]
    print(f"共 {len(jobs)} 条路线待采集 ...")

    results: Dict[str, List[Dict[str, Any]]] = {}
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(parse_tour, slug): (rid, slug) for rid, slug in jobs}
        for i, fut in enumerate(cf.as_completed(futures), 1):
            rid, slug = futures[fut]
            results.setdefault(rid, []).append(fut.result())
            print(f"  [{i}/{len(jobs)}] {rid}/{slug}")

    payload = {
        "source": "graubuenden.ch (Graubünden Tourism, official)",
        "harvestedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "resorts": results,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"已写入 {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
