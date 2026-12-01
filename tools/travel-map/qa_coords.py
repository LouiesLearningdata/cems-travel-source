#!/usr/bin/env python3
"""坐标 QA：按「同国已确认坐标」的包围盒 + 大洲粗包围盒，剔除明显错位的缓存条目。

被剔除的 key 会在下次 geocode.py 运行时重新解析（缓存缺失即重跑），
最终仍未解析的目的地会在 gen_data.py 中回退到国家中心（approx）。

用法：
    python3 qa_coords.py [--apply]   # 不带 --apply 只报告
"""
import json
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(BASE, "coords_cache.json")
COUNTRY_FILE = os.path.join(BASE, "country_names.json")

CONTINENT_BBOX = {
    "欧洲": (27, 82, -30, 60),
    "亚洲": (-11, 62, 25, 155),
    "非洲": (-37, 38, -30, 60),
    "北美洲": (5, 76, -180, -50),
    "南美洲": (-58, 15, -115, -30),
    "大洋洲": (-50, 25, 110, 215),  # 110E ~ 145W，覆盖斐济/萨摩亚/塔希提
}
# 跨洲国家：不做大洲校验，只按本国包围盒判断
TRANSCONTINENTAL = {"俄罗斯", "土耳其", "哈萨克斯坦", "格鲁吉亚", "亚美尼亚", "阿塞拜疆", "埃及", "西班牙", "葡萄牙", "法国", "荷兰", "丹麦", "美国"}

APPLY = "--apply" in sys.argv


def in_bbox(lat: float, lon: float, box) -> bool:
    la0, la1, lo0, lo1 = box
    if not (la0 <= lat <= la1):
        return False
    if lo0 <= lon <= lo1:
        return True
    # 跨 180° 经线：把负经度换算为正值再判断
    return lo0 <= lon + 360 <= lo1


def main():
    cache = json.load(open(CACHE, encoding="utf-8"))
    country = json.load(open(COUNTRY_FILE, encoding="utf-8"))
    # 国家 → 大洲（借助 gen_data 的概览表）
    import pandas as pd

    ov = pd.read_excel(os.path.join(BASE, "input", "source.xlsx"), sheet_name="06_国家概览")
    cont_of = {str(r["国家/地区"]): str(r["洲"]) for _, r in ov.iterrows()}

    # 1) 每国用 matched=True 的条目构建包围盒
    boxes = {}
    for k, v in cache.items():
        if not v.get("matched"):
            continue
        zh = k.split("|", 1)[0]
        b = boxes.setdefault(zh, [90, -90, 180, -180])
        b[0] = min(b[0], v["lat"])
        b[1] = max(b[1], v["lat"])
        b[2] = min(b[2], v["lon"])
        b[3] = max(b[3], v["lon"])

    bad = []
    for k, v in list(cache.items()):
        zh = k.split("|", 1)[0]
        lat, lon = v["lat"], v["lon"]
        cont = cont_of.get(zh, "")
        ok = True
        reason = ""
        if zh in boxes:
            b = boxes[zh]
            pad_lat = max(2.0, (b[1] - b[0]) * 0.25)
            pad_lon = max(2.0, (b[3] - b[2]) * 0.25)
            if not (b[0] - pad_lat <= lat <= b[1] + pad_lat and b[2] - pad_lon <= lon <= b[3] + pad_lon):
                ok = False
                reason = f"outside country bbox {b[0]:.1f},{b[1]:.1f},{b[2]:.1f},{b[3]:.1f}"
        if ok and zh not in TRANSCONTINENTAL and cont in CONTINENT_BBOX and not in_bbox(lat, lon, CONTINENT_BBOX[cont]):
            ok = False
            reason = f"outside continent bbox {cont}"
        if not ok:
            bad.append((k, round(lat, 3), round(lon, 3), reason, v.get("src", "nominatim"), v.get("display", "")[:40]))

    print(f"[qa] 待剔除 {len(bad)} 条 / 总 {len(cache)}")
    for b in bad[:60]:
        print("   ", b)
    if APPLY and bad:
        for k, *_ in bad:
            cache.pop(k, None)
        json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"[qa] 已剔除并写回，剩余 {len(cache)} 条")
    else:
        print("[qa] 未写入（加 --apply 生效）")


if __name__ == "__main__":
    main()
