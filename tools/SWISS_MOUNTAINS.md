# 瑞士山区知识库（格劳宾登样板）

底层知识库 + 行程推荐接入 + 卡片展示的第一批成果，覆盖**格劳宾登（Graubünden）州 18 个山区度假区、53 条徒步路线**。

## 一、数据来源（全部为官方）

| 层 | 来源 | 说明 |
|---|---|---|
| 度假区 + 路线数值 | 格劳宾登州官方旅游局 [graubuenden.ch](https://www.graubuenden.ch/en/tours/) | 里程、时长、累计爬升/下降、最高/最低点、官方难度（Simple/Medium/Difficult）、技术-体力 6 级评分、起点坐标、官方 GPX/KML |
| 度假区官网 / 天气页 / 缆车页 | 各缆车公司官方网站 | 采集时逐个请求验证 HTTP 200 |
| 中文名、到达方式、亮点、季节 | 人工整理 | 数值字段一律不手工填写，只做中文表达与体验描述 |

站点地图里共有 4710 条官方路线页面，本次按度假区关键词筛出 1008 条候选，人工精选 54 条，复核后剔除 1 条。

## 二、文件清单

| 文件 | 作用 |
|---|---|
| `client/public/data/travel/swiss-mountains/grisons.json` | 知识库本体（前端静态加载；server 侧经 `config.travelKbDir` 读取） |
| `client/src/server/mountainWeatherPoints.mjs` | 官方信息点位表（自动生成，供 Netlify Function 使用） |
| `client/src/server/mountainWeatherCore.mjs` | 天气查询核心：官方解析优先 + Open-Meteo 兜底 |
| `client/netlify/functions/mountain-weather.mjs` | 线上接口 `/api/mountain/weather` |
| `client/vite.config.ts` | 本地同源实现（复用同一 core，保证本地/线上一致） |
| `server/src/tools/mountainKb.ts` | 行程 Agent 的山区候选检索 |
| `client/src/composables/useMountainKb.ts` | 前端加载知识库 + 按需查天气 |
| `client/src/components/trip/MountainTrailCard.vue` | 行程卡片里的山区路线子卡 |

采集与构建脚本：

```bash
python3 tools/harvest_grisons.py -o /tmp/grisons_raw.json          # 抓官方路线页
# 人工维护 tools/swiss_mountains_meta.json（中文名/亮点/官方链接）
python3 tools/build_swiss_mountains_kb.py \
    --raw /tmp/grisons_raw.json \
    --meta tools/swiss_mountains_meta.json \
    --out client/public/data/travel/swiss-mountains/grisons.json
python3 tools/gen_mountain_weather_points.py                        # 同步点位表
```

## 三、官方天气页验证结果

18 个度假区的官方天气页均已请求验证（HTTP 200）。能否被服务端直接解析，取决于页面是服务端渲染还是前端 JS 渲染：

**可静态解析（7 个）**：Pizol（专属解析器）、Arosa、Lenzerheide（共用模板解析器）、Vals、Davos、Pontresina、Corvatsch/Diavolezza

**JS 渲染，服务端取不到数值（11 个）**：科尔维利亚（stmoritz.com）、穆奥塔斯穆拉尔、上阿尔卑-塞德龙、维亚马拉、弗利姆斯-拉克斯、斯库奥尔、萨姆瑙恩、萨菲恩谷、布拉姆布吕施、阿尔布拉-菲利苏尔

后者仍会在卡片上给出**官方页面链接**（用户点开即可看到实时数据），同时自动降级到 Open-Meteo 提供数值，并在界面上明确标注「气象数据兜底」，不冒充官方数据。

## 四、已知口径差异（已标注进数据）

1. **官方的累计爬升常包含缆车上升段**。例如海蒂·吉吉主题步道官方标 +1077m、难度 Simple，实际是坐缆车上升后走平路。这类条目已自动加注「官方标注的累计爬升含缆车上升段，步道本体平缓」。
2. **个别官方时长偏短**，疑似骑行口径（如罗塞格谷 13.9km 标 1:15），已在 `note` 字段提示按实际体力预留时间。
3. **难度以官方为准**：官方 Simple→T1、Medium→T2、Difficult→T3；人工标注只在官方缺失时兜底。
4. **Pizol 行政区属 St. Gallen 州**（紧邻格劳宾登州界、属 Heidiland 旅游区），因是你指定的样例而保留，数据里已注明。
5. 剔除「Safien Valley rock tunnels and Rhine Gorge」：官方页面自述为 gravel bike 路线（71km），不属于徒步范畴。

## 五、扩到下一个州

1. 在 `tools/harvest_grisons.py` 里按同样结构新增州的 `RESORTS` 映射（度假区 → 官方 tour slug）
2. 在 `tools/swiss_mountains_meta.json` 补度假区与路线的中文信息、官方链接
3. 跑构建脚本产出 `<canton>.json`，并同步 `mountainWeatherPoints.mjs`
4. `mountainWeatherCore.mjs` 中 `findMountainPoint` 改为加载全部州的点位表即可
