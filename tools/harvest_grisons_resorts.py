#!/usr/bin/env python3
"""格劳宾登山区「度假区层」官方信息点位采集。

对每个度假区：
  1. 在候选官网列表中找出可访问（HTTP 200）的官方站点
  2. 从站点首页中发现官方天气页 / 缆车（设施开放）页链接
  3. 逐个验证链接可达性，产出「已验证的信息点位」

用法：
    python3 tools/harvest_grisons_resorts.py -o /tmp/grisons_resorts_raw.json
"""
import argparse
import concurrent.futures as cf
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"

# 度假区 id -> 候选官方站点（按顺序探测，取第一个可访问）
RESORT_SITES: Dict[str, List[str]] = {
    "pizol": ["https://www.pizol.com/"],
    "brambruesch": ["https://www.brambrueesch.ch/", "https://www.chur.ch/"],
    "corviglia": ["https://www.bergbahnen.stmoritz.ch/", "https://www.stmoritz.ch/"],
    "corvatsch": ["https://www.corvatsch.ch/"],
    "diavolezza": ["https://www.diavolezza.ch/"],
    "muottas-muragl": ["https://www.muottasmuragl.ch/"],
    "oberalp-sedrun": ["https://www.sedrundisentis.ch/", "https://www.disentis-sedrun.ch/", "https://www.andermatt-sedrun-sports.ch/"],
    "viamala": ["https://www.viamala.ch/"],
    "davos-klosters": ["https://www.davos.ch/", "https://www.klosters.ch/"],
    "arosa": ["https://www.arosa.ch/", "https://www.arosalenzerheide.swiss/"],
    "lenzerheide": ["https://www.lenzerheide.swiss/", "https://www.arosalenzerheide.swiss/"],
    "flims-laax": ["https://www.flims.ch/", "https://www.laax.com/"],
    "scuol": ["https://www.scuol.ch/", "https://www.engadin-scuol.ch/"],
    "samnaun": ["https://www.samnaun.ch/", "https://www.silvretta-arena.ch/"],
    "vals": ["https://www.vals.ch/", "https://www.valserberg.ch/"],
    "safiental": ["https://www.safiental.ch/"],
    "pontresina": ["https://www.pontresina.ch/", "https://www.engadin.ch/"],
    "albula-filisur": ["https://www.berguen-filisur.ch/", "https://www.albula.ch/"],
}

# 官方页面中用于定位「天气页 / 缆车页」的关键词
WEATHER_HINTS = ("wetter", "weather", "meteo", "schnee", "snow", "bericht", "report")
LIFT_HINTS = ("anlagen", "bahnen", "lifts", "offen", "betrieb", "fahrplan", "open", "status")


def get(url: str, timeout: int = 25) -> Tuple[Optional[int], Optional[str], Optional[str]]:
    """返回 (status, final_url, html)。"""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "de,en"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.geturl(), resp.read().decode("utf-8", errors="ignore")
    except urllib.error.HTTPError as e:
        return e.code, url, None
    except Exception as e:  # noqa: BLE001
        print(f"[warn] {url}: {e}", file=sys.stderr)
        return None, url, None


def discover_links(base: str, html_: str) -> Dict[str, List[str]]:
    """从首页 HTML 中找出符合天气 / 缆车关键词的内部链接。"""
    found: Dict[str, List[str]] = {"weather": [], "lifts": []}
    for m in re.finditer(r'href="([^"#]+)"', html_):
        href = m.group(1)
        url = urllib.parse.urljoin(base, href)
        if urllib.parse.urlparse(url).netloc.replace("www.", "") not in urllib.parse.urlparse(base).netloc.replace("www.", ""):
            continue
        low = (url + " " + href).lower()
        if any(h in low for h in WEATHER_HINTS):
            found["weather"].append(url)
        elif any(h in low for h in LIFT_HINTS):
            found["lifts"].append(url)
    for k in found:
        seen, uniq = set(), []
        for u in found[k]:
            if u not in seen:
                seen.add(u)
                uniq.append(u)
        found[k] = uniq[:6]
    return found


def probe_resort(rid: str, candidates: List[str]) -> Dict[str, Any]:
    site: Optional[str] = None
    status: Optional[int] = None
    html_: Optional[str] = None
    for url in candidates:
        st, final, body = get(url)
        if st == 200 and body:
            site, status, html_ = final, st, body
            break
        print(f"  [{rid}] {url} -> {st}")
    if not site:
        return {"id": rid, "siteUrl": None, "verified": False, "weatherUrl": None, "liftsUrl": None}

    links = discover_links(site, html_ or "")
    verified: Dict[str, Any] = {"weatherUrl": None, "liftsUrl": None, "candidates": {}}
    for kind in ("weather", "lifts"):
        for u in links[kind]:
            st, final, _ = get(u)
            verified["candidates"].setdefault(kind, []).append({"url": final, "status": st})
            if st == 200 and not verified[f"{kind}Url"]:
                verified[f"{kind}Url"] = final
    return {
        "id": rid,
        "siteUrl": site,
        "siteStatus": status,
        "verified": True,
        "weatherUrl": verified["weatherUrl"],
        "liftsUrl": verified["liftsUrl"],
        "candidates": verified["candidates"],
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--out", default="/tmp/grisons_resorts_raw.json")
    args = ap.parse_args()

    with cf.ThreadPoolExecutor(max_workers=5) as pool:
        futs = {pool.submit(probe_resort, rid, urls): rid for rid, urls in RESORT_SITES.items()}
        results = {}
        for fut in cf.as_completed(futs):
            rid = futs[fut]
            results[rid] = fut.result()
            r = results[rid]
            print(f"[ok] {rid}: site={r.get('siteUrl')} weather={r.get('weatherUrl')} lifts={r.get('liftsUrl')}")

    out = {
        "harvestedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "note": "官方站点/天气页由脚本探测并验证 HTTP 200",
        "resorts": results,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print(f"已写入 {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
