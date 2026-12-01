# 从当前位置前往地点

适用入口：地点卡片、行程地图中的地点详情、新工作区的地点清单与正式行程、旅行中模式的下一站及周边地点。

1. 点击“从当前位置出发”，进入需要 Google 登录的 `/navigate` 页面。
2. 点击“获取我的当前位置”，按需请求浏览器单次定位。页面显示定位精度与获取时间；不会在进入页面时自动弹定位请求。
3. 选择公共交通、步行或驾车，点击“在 Google Maps 查看路线”。导航链接带有明确的起点、目的地和出行方式。
4. 拒绝定位、定位超时、设备不可用时，可切换“手动填写”，输入酒店、车站或地址。不会用上一个景点冒充当前位置。

本页取得的定位仅保留在页面内存中；不读写旧旅行中模式的定位缓存，不保存到 CloudBase，不写入站内 URL、旅行记录或分享。离开页面、清除位置、切换出发地方式时丢弃定位。用户主动打开外部路线时，所选出发地与目的地交给 Google Maps。地图底图使用 OpenStreetMap，按可见范围加载瓦片并保留版权署名；不预抓取或提供离线下载。

目的地已有坐标时使用坐标；缺坐标时按名称查找，并明确提醒核实入口。页面不将直线距离或编辑估计包装成真实交通时间。实际班次、换乘、道路及用时由 Google Maps 的结果提供。

生产环境需要 HTTPS 和浏览器/系统的位置权限。localhost 可用于本地开发；具体设备是否提供位置取决于浏览器和系统定位服务。

实现不新增付费路线 API、前端密钥或数据库权限。Google Maps URLs 使用 `api=1`、`origin`、`destination`、`travelmode` 和 `dir_action=navigate`。

验证命令：

```sh
cd server
node --import tsx --test ../client/tests/navigation.test.mjs
cd ../client
npm run type-check
npm run build
```

接口依据：[Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started#directions)、[W3C Geolocation](https://www.w3.org/TR/geolocation/)。

## 本地验收（2026-10-15）

- 9 项导航与定位异常测试、TypeScript 检查、生产构建通过。
- 已从旧瑞士行程的 Grindelwald First 地点卡片进入路线页，保留目标坐标 `46.6667, 8.0536`。手动地址的三种出行方式参数正确；空白地址禁用路线按钮。
- 用公开示例地址 `Zürich HB, Switzerland` 打开 Google Maps，页面正确显示起点、目标坐标及选中的公共交通路线。
- 内置浏览器的真实定位请求返回超时；页面退出加载并提示手动填写。真实设备成功定位仍需在开启位置服务的手机或浏览器上验收，未用浏览器伪造坐标替代。
- 已验证缺失坐标按名称查找、无效坐标报错、390 px 手机布局和桌面布局。底图加载与署名正常。原 CARTO 接口返回“API KEY REQUIRED”图片，所选地点地图已改用 OSM 官方瓦片；遵循其[瓦片使用政策](https://operations.osmfoundation.org/policies/tiles/)。
- 导航页沿用 Google 会话守卫，没有新增 CloudBase 表、数据库写入、权限或服务端密钥。浏览器日志中的旧行程 Google/Mapbox 路由请求告警仍属于原有路线模块；新导航使用外部 Google Maps URL，不依赖这些密钥。
- 本地验收后已于 2026-10-15 发布至 [正式站点](https://travel-time-matcher.netlify.app)，部署 `6ad10156e0dc7c4cec8636e3` 为 production / ready，三个原有 Netlify 函数一并保留。正式 Netlify 地址已完成真实 Google 登录；真实设备成功定位仍未验收。用户要求只使用 Netlify 默认域名，未保存 `johnchen.site` 的 OAuth 变更。
