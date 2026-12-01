#!/usr/bin/env python3
"""从瑞士山区知识库生成「官方信息点位表」。

为什么需要这一步：Netlify Function 部署时拿不到 public/ 的静态数据文件，
因此把度假区的官方天气页 / 缆车页 / 坐标预先生成为一个 ES 模块，
由 netlify/functions/mountain-weather.mjs 与本地 vite 中间件共同 import。

用法：
    python3 tools/gen_mountain_weather_points.py \
        --kb client/public/data/travel/swiss-mountains/grisons.json \
        --out client/src/server/mountainWeatherPoints.mjs
"""
import argparse
import json
import os

HEADER = """/**
 * 瑞士山区「官方信息点位表」（由 tools/gen_mountain_weather_points.py 自动生成，请勿手改）。
 *
 * weatherUrl / liftsUrl 均为各缆车公司官方页面，采集时已验证可访问（HTTP 200）。
 * weatherParseable 表示该页面是服务端渲染、可被服务端直接解析出温度；
 * 为 false 的站点是前端 JS 渲染，服务端抓不到数值，会自动降级到 Open-Meteo，
 * 但仍会把官方链接返回给前端，用户可点开查看实时数据。
 */
export const MOUNTAIN_POINTS = [
"""

FOOTER = """]

export function findMountainPoint(id) {
  return MOUNTAIN_POINTS.find((p) => p.id === id) || null
}
"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--kb", default="client/public/data/travel/swiss-mountains/grisons.json")
    ap.add_argument("--out", default="client/src/server/mountainWeatherPoints.mjs")
    args = ap.parse_args()

    with open(args.kb, encoding="utf-8") as f:
        kb = json.load(f)

    rows = []
    for r in kb["resorts"]:
        o = r.get("official") or {}
        rows.append({
            "id": r["id"],
            "nameZh": r["nameZh"],
            "lat": r["lat"],
            "lon": r["lon"],
            "altTopM": r.get("altTopM"),
            "weatherUrl": o.get("weatherUrl"),
            "liftsUrl": o.get("liftsUrl"),
            "siteUrl": o.get("siteUrl"),
            "weatherParseable": bool(o.get("weatherParseable")),
        })

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(HEADER)
        for row in rows:
            f.write("  " + json.dumps(row, ensure_ascii=False, sort_keys=True) + ",\n")
        f.write(FOOTER)

    print(f"已写入 {args.out}（{len(rows)} 个点位）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
