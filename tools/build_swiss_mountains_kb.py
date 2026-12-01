#!/usr/bin/env python3
"""把官方抓取结果（harvest_grisons.py）与人工元数据（swiss_mountains_meta.json）
合并成前端/后端共用的瑞士山区知识库 grisons.json。

用法：
    python3 tools/harvest_grisons.py -o /tmp/grisons_raw.json
    python3 tools/build_swiss_mountains_kb.py \
        --raw /tmp/grisons_raw.json \
        --meta tools/swiss_mountains_meta.json \
        --out client/public/data/travel/swiss-mountains/grisons.json
"""
import argparse
import json
import os
import time
from typing import Any, Dict, List, Optional

# 州旅游局的三档难度 -> 瑞士 SAC 徒步难度分级
DIFFICULTY_TO_SAC = {"simple": "T1", "medium": "T2", "difficult": "T3", "easy": "T1"}


def load(path: str) -> Dict[str, Any]:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def resort_center(trails: List[Dict[str, Any]]) -> Optional[tuple]:
    pts = [(t["startLat"], t["startLon"]) for t in trails if t.get("startLat") and t.get("startLon")]
    if not pts:
        return None
    return (round(sum(p[0] for p in pts) / len(pts), 5), round(sum(p[1] for p in pts) / len(pts), 5))


def build_trail(raw: Dict[str, Any], resort_id: str, meta: Dict[str, Any]) -> Dict[str, Any]:
    m = meta.get(raw["slug"], {})
    official_diff = (raw.get("difficultyEn") or "").strip()
    # 难度以官方页面为准（Simple/Medium/Difficult -> T1/T2/T3），人工标注只在官方缺失时兜底
    sac = DIFFICULTY_TO_SAC.get(official_diff.lower()) or m.get("sac")
    note = m.get("note")
    # 官方的累计爬升常把「缆车上升段」算进去，这类路线单看爬升会误导，自动标注口径
    if not note and sac == "T1" and (raw.get("elevationGainM") or 0) >= 600:
        note = "官方标注的累计爬升含缆车上升段，步道本体平缓"
    return {
        "id": raw["slug"],
        "resortId": resort_id,
        "nameZh": m.get("nameZh") or raw.get("titleEn"),
        "nameEn": raw.get("titleEn"),
        "url": raw.get("url"),
        "sac": sac,
        "difficultyOfficial": official_diff or None,
        "technique": raw.get("technique"),
        "fitness": raw.get("fitness"),
        "distanceKm": raw.get("distanceKm"),
        "durationHours": raw.get("durationHours"),
        "elevationGainM": raw.get("elevationGainM"),
        "elevationLossM": raw.get("elevationLossM"),
        "highestPointM": raw.get("highestPointM"),
        "lowestPointM": raw.get("lowestPointM"),
        "startLat": raw.get("startLat"),
        "startLon": raw.get("startLon"),
        "liftStation": m.get("liftStation"),
        "bestMonths": m.get("bestMonths"),
        "highlightsZh": m.get("highlightsZh", []),
        "note": note,
        "gpx": (raw.get("track") or {}).get("gpx"),
        "kml": (raw.get("track") or {}).get("kml"),
        "status": raw.get("status"),
        "source": {"url": raw.get("url"), "fetchedAt": raw.get("fetchedAt")},
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="/tmp/grisons_raw.json")
    ap.add_argument("--meta", default="tools/swiss_mountains_meta.json")
    ap.add_argument("--out", default="client/public/data/travel/swiss-mountains/grisons.json")
    args = ap.parse_args()

    raw, meta_file = load(args.raw), load(args.meta)
    resort_meta, trail_meta = meta_file["resorts"], meta_file["trails"]
    excluded = set(meta_file.get("excludedTrails", {}))

    resorts: List[Dict[str, Any]] = []
    stats = {"resorts": 0, "trails": 0, "excluded": 0, "noMetaName": []}

    for resort_id, raw_trails in raw["resorts"].items():
        rm = resort_meta.get(resort_id)
        if not rm:
            print(f"[warn] 缺少度假区元数据：{resort_id}，已跳过")
            continue
        trails = []
        for rt in raw_trails:
            if rt.get("error"):
                continue
            if rt["slug"] in excluded:
                stats["excluded"] += 1
                continue
            if rt["slug"] not in trail_meta:
                stats["noMetaName"].append(rt["slug"])
            trails.append(build_trail(rt, resort_id, trail_meta))
        trails.sort(key=lambda t: (t["sac"] or "T9", t["distanceKm"] or 0))

        center = resort_center(trails)
        resorts.append({
            "id": resort_id,
            "nameZh": rm["nameZh"],
            "nameLocal": rm["nameLocal"],
            "townZh": rm["townZh"],
            "townLocal": rm["townLocal"],
            "canton": rm["canton"],
            "lat": center[0] if center else None,
            "lon": center[1] if center else None,
            "altBaseM": rm["altBaseM"],
            "altTopM": rm["altTopM"],
            "official": {
                "siteUrl": rm["siteUrl"],
                "weatherUrl": rm["weatherUrl"],
                "liftsUrl": rm["liftsUrl"],
                "weatherParseable": rm["weatherParseable"],
            },
            "accessZh": rm["accessZh"],
            "bestMonths": rm["bestMonths"],
            "tags": rm["tags"],
            "introZh": rm["introZh"],
            "trailCount": len(trails),
            "trails": trails,
        })
        stats["trails"] += len(trails)

    resorts.sort(key=lambda r: r["nameZh"])
    stats["resorts"] = len(resorts)

    payload = {
        "version": 1,
        "canton": {"code": "GR", "nameZh": "格劳宾登", "nameLocal": "Graubünden", "country": "瑞士"},
        "updatedAt": time.strftime("%Y-%m-%d"),
        "sources": {
            "trails": "格劳宾登州官方旅游局 graubuenden.ch（里程/时长/爬升/难度/坐标/轨迹文件）",
            "resorts": "各缆车公司官方网站（天气页与运营信息点位，均已验证可访问）",
            "weatherFallback": "Open-Meteo（官方页面无法解析时的兜底）",
        },
        "stats": stats,
        "resorts": resorts,
    }

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(f"已写入 {args.out}")
    print(f"  度假区 {stats['resorts']} 个 / 路线 {stats['trails']} 条 / 剔除 {stats['excluded']} 条")
    if stats["noMetaName"]:
        print(f"  缺少中文名的路线（{len(stats['noMetaName'])}）：{stats['noMetaName']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
