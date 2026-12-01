/**
 * 瑞士山区「官方信息点位表」（由 tools/gen_mountain_weather_points.py 自动生成，请勿手改）。
 *
 * weatherUrl / liftsUrl 均为各缆车公司官方页面，采集时已验证可访问（HTTP 200）。
 * weatherParseable 表示该页面是服务端渲染、可被服务端直接解析出温度；
 * 为 false 的站点是前端 JS 渲染，服务端抓不到数值，会自动降级到 Open-Meteo，
 * 但仍会把官方链接返回给前端，用户可点开查看实时数据。
 */
export const MOUNTAIN_POINTS = [
  {"altTopM": 2345, "id": "oberalp-sedrun", "lat": 46.65981, "liftsUrl": null, "lon": 8.67116, "nameZh": "上阿尔卑山口 - 塞德龙", "siteUrl": "https://www.andermatt-sedrun-disentis.ch/disentis-sedrun/de/", "weatherParseable": false, "weatherUrl": "https://www.andermatt-sedrun-disentis.ch/de/journey/weather/group/wetter-alle"},
  {"altTopM": 2865, "id": "lenzerheide", "lat": 46.73556, "liftsUrl": "https://arosalenzerheide.swiss/de/Lenzerheide/Aktuell/Heute-offen", "lon": 9.56166, "nameZh": "伦策海德", "siteUrl": "https://arosalenzerheide.swiss/de/Lenzerheide", "weatherParseable": true, "weatherUrl": "https://arosalenzerheide.swiss/de/Lenzerheide/Aktuell/Wetter"},
  {"altTopM": 2172, "id": "brambruesch", "lat": 46.82883, "liftsUrl": "https://www.siscontrol.ch/report/chur?header=false&footer=true&legend=true&columns=1", "lon": 9.5158, "nameZh": "布拉姆布吕施（库尔城市山）", "siteUrl": "https://www.churbergbahnen.ch/", "weatherParseable": false, "weatherUrl": "https://www.churbergbahnen.ch/"},
  {"altTopM": 3018, "id": "flims-laax", "lat": 46.83089, "liftsUrl": null, "lon": 9.28449, "nameZh": "弗利姆斯 - 拉克斯", "siteUrl": "https://www.laax.com/", "weatherParseable": false, "weatherUrl": "https://www.laax.com/de/weather"},
  {"altTopM": 2785, "id": "scuol", "lat": 46.80225, "liftsUrl": "https://www.engadin.com/de/erlebnisse/sommer/bergbahnen-scuol", "lon": 10.29043, "nameZh": "斯库奥尔（下恩加丁）", "siteUrl": "https://www.engadin.com/de", "weatherParseable": false, "weatherUrl": "https://www.engadin.com/de/wetter"},
  {"altTopM": 2900, "id": "vals", "lat": 46.62596, "liftsUrl": null, "lon": 9.48112, "nameZh": "瓦尔斯", "siteUrl": "https://vals.ch/", "weatherParseable": true, "weatherUrl": "https://vals.ch/aktuell/wetter/"},
  {"altTopM": 2222, "id": "pizol", "lat": 46.98263, "liftsUrl": "https://pizol.com/planen-buchen/betriebszeiten-sommer/", "lon": 9.43927, "nameZh": "皮佐尔", "siteUrl": "https://www.pizol.com/", "weatherParseable": true, "weatherUrl": "https://pizol.com/aktuell/wetter/"},
  {"altTopM": 3303, "id": "corvatsch", "lat": 46.42867, "liftsUrl": "https://www.corvatsch-diavolezza.ch/betriebszeiten-tarife/betriebszeiten", "lon": 9.81056, "nameZh": "科尔瓦奇", "siteUrl": "https://www.corvatsch-diavolezza.ch/berge/corvatsch", "weatherParseable": true, "weatherUrl": "https://www.corvatsch-diavolezza.ch/aktuelles/wetter"},
  {"altTopM": 3057, "id": "corviglia", "lat": 46.50854, "liftsUrl": "https://www.stmoritz.com/live/anlagen-pisten", "lon": 9.82158, "nameZh": "科尔维利亚（圣莫里茨）", "siteUrl": "https://www.stmoritz.com/", "weatherParseable": false, "weatherUrl": "https://www.stmoritz.com/live/wetter"},
  {"altTopM": 2456, "id": "muottas-muragl", "lat": 46.52192, "liftsUrl": "https://www.muottasmuragl.ch/de/anlagen", "lon": 9.90241, "nameZh": "穆奥塔斯穆拉尔", "siteUrl": "https://www.muottasmuragl.ch/de", "weatherParseable": false, "weatherUrl": "https://www.muottasmuragl.ch/de"},
  {"altTopM": 1000, "id": "viamala", "lat": 46.69705, "liftsUrl": null, "lon": 9.44068, "nameZh": "维亚马拉峡谷", "siteUrl": "https://viamala.ch/", "weatherParseable": false, "weatherUrl": "https://viamala.ch/informieren/aktuelles/wetter.html"},
  {"altTopM": 2900, "id": "samnaun", "lat": 46.96184, "liftsUrl": "https://www.samnaun.ch/de/aktivitaeten-erlebnisse/sommer/bergbahnen", "lon": 10.36813, "nameZh": "萨姆瑙恩", "siteUrl": "https://www.samnaun.ch/de", "weatherParseable": false, "weatherUrl": "https://www.samnaun.ch/de/wetter"},
  {"altTopM": 1962, "id": "safiental", "lat": 46.70296, "liftsUrl": null, "lon": 9.30586, "nameZh": "萨菲恩谷", "siteUrl": "https://safiental.ch/DE/home.html", "weatherParseable": false, "weatherUrl": "https://safiental.ch/DE/wetter.html"},
  {"altTopM": 2540, "id": "pontresina", "lat": 46.49045, "liftsUrl": null, "lon": 9.90701, "nameZh": "蓬特雷西纳（上恩加丁）", "siteUrl": "https://www.pontresina.ch/de", "weatherParseable": true, "weatherUrl": "https://www.pontresina.ch/de/berichte/wetter"},
  {"altTopM": 2844, "id": "davos-klosters", "lat": 46.81715, "liftsUrl": "https://dkb.ch/", "lon": 9.85593, "nameZh": "达沃斯 - 克洛斯特斯", "siteUrl": "https://www.davos.ch/", "weatherParseable": true, "weatherUrl": "https://www.davos.ch/informieren/news-aktuelles/wetterprognosen"},
  {"altTopM": 2978, "id": "diavolezza", "lat": 46.41209, "liftsUrl": "https://www.corvatsch-diavolezza.ch/betriebszeiten-tarife/betriebszeiten", "lon": 9.96519, "nameZh": "迪亚沃莱扎", "siteUrl": "https://www.corvatsch-diavolezza.ch/berge/diavolezza", "weatherParseable": true, "weatherUrl": "https://www.corvatsch-diavolezza.ch/aktuelles/wetter"},
  {"altTopM": 1919, "id": "albula-filisur", "lat": 46.66659, "liftsUrl": "https://www.berguen-filisur.graubuenden.ch/de/sportbahnen/sesselbahn-hoehe", "lon": 9.75099, "nameZh": "阿尔布拉 - 菲利苏尔", "siteUrl": "https://www.berguen-filisur.graubuenden.ch/de", "weatherParseable": false, "weatherUrl": "https://www.berguen-filisur.graubuenden.ch/de/wetter"},
  {"altTopM": 2653, "id": "arosa", "lat": 46.76334, "liftsUrl": "https://arosalenzerheide.swiss/de/Skigebiet/Bergbahnen/Betriebszeiten", "lon": 9.6403, "nameZh": "阿罗萨", "siteUrl": "https://arosalenzerheide.swiss/de/Arosa", "weatherParseable": true, "weatherUrl": "https://arosalenzerheide.swiss/de/Arosa/Aktuell/Wetter"},
]

export function findMountainPoint(id) {
  return MOUNTAIN_POINTS.find((p) => p.id === id) || null
}
