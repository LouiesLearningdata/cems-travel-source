export type Localized = readonly [chinese: string, english: string]

// Map positions represent the named locality or point of interest, not GPS tracks.
export const swissPlaces = {
  stGallen: { name: ['圣加仑', 'St. Gallen'], coord: [47.4216, 9.3696] },
  zurich: { name: ['苏黎世', 'Zürich'], coord: [47.3782, 8.5402] },
  rigi: { name: ['瑞吉山', 'Mount Rigi'], coord: [47.0568, 8.4853] },
  lakeLucerne: { name: ['卢塞恩湖', 'Lake Lucerne'], coord: [47.0112, 8.3880] },
  lungern: { name: ['龙疆', 'Lungern'], coord: [46.7859, 8.1617] },
  interlaken: { name: ['因特拉肯', 'Interlaken'], coord: [46.6912, 7.8690] },
  lauterbrunnen: { name: ['劳特布伦嫩', 'Lauterbrunnen'], coord: [46.5996, 7.9088] },
  stechelberg: { name: ['施特歇尔贝格', 'Stechelberg'], coord: [46.55545, 7.90196] },
  murren: { name: ['米伦', 'Mürren'], coord: [46.5593, 7.8927] },
  gimmelwald: { name: ['吉梅尔瓦尔德', 'Gimmelwald'], coord: [46.5463, 7.8924] },
  wengen: { name: ['翁根', 'Wengen'], coord: [46.6046, 7.9208] },
  kleineScheidegg: { name: ['小夏戴克', 'Kleine Scheidegg'], coord: [46.5852, 7.9618] },
  grindelwald: { name: ['格林德瓦', 'Grindelwald'], coord: [46.6240, 8.0346] },
  zermatt: { name: ['采尔马特', 'Zermatt'], coord: [46.0243, 7.7479] },
  sunnegga: { name: ['苏内加', 'Sunnegga'], coord: [46.0173, 7.7700] },
  brienz: { name: ['布里恩茨', 'Brienz'], coord: [46.7550, 8.0392] },
  lakeBrienz: { name: ['布里恩茨湖', 'Lake Brienz'], coord: [46.7380, 7.9730] },
  first: { name: ['菲斯特', 'First'], coord: [46.6608, 8.0547] },
} as const satisfies Record<string, { name: Localized; coord: readonly [number, number] }>

export type SwissPlaceId = keyof typeof swissPlaces
export type JourneyMode = 'train' | 'boat' | 'cable' | 'walk' | 'visit'
export interface JourneyStop {
  place: SwissPlaceId
  mode: JourneyMode
  title: Localized
  note?: Localized
}
export interface JourneyDay {
  date: string
  area: Localized
  heading: Localized
  stops: readonly JourneyStop[]
}

// Based on the traveler's corrected Swiss Journal source notes, 8–12 October 2026.
// The only times stated below are documented photo times, not timetable entries.
export const swissJourney: readonly JourneyDay[] = [
  {
    date: '2026-10-08', area: ['瑞吉山与湖区', 'Rigi & the lakes'], heading: ['从瑞吉山到龙疆湖', 'From Mount Rigi to Lungern'],
    stops: [
      { place: 'zurich', mode: 'train', title: ['在苏黎世会合', 'Meet in Zürich'] },
      { place: 'stGallen', mode: 'train', title: ['经圣加仑继续出发', 'Continue via St. Gallen'] },
      { place: 'rigi', mode: 'visit', title: ['上瑞吉山', 'Visit Mount Rigi'], note: ['山区有低云，随后下山转往湖区。', 'Low cloud covered the hills before the group headed down toward the lake.'] },
      { place: 'lakeLucerne', mode: 'boat', title: ['乘船游卢塞恩湖', 'Cruise on Lake Lucerne'], note: ['13:21 和 14:19 拍下船上的旗帜与云雾湖岸。', 'The boat flag and misty shore were photographed at 13:21 and 14:19.'] },
      { place: 'lungern', mode: 'train', title: ['搭景观列车，在龙疆下车拍照', 'Take the scenic train and stop for photos in Lungern'], note: ['先从车上看见龙疆湖，傍晚下车在湖区拍照。', 'First came the lake view from the train, then a stop for evening photos.'] },
      { place: 'interlaken', mode: 'train', title: ['继续前往因特拉肯', 'Continue to Interlaken'], note: ['这里是当天的终点，也是第二天山村环线的起点。', 'The day ended here, ready for the mountain village loop the next morning.'] },
    ],
  },
  {
    date: '2026-10-09', area: ['少女峰地区', 'Jungfrau region'], heading: ['山谷、山村和高山列车', 'A valley, mountain villages and high railways'],
    stops: [
      { place: 'interlaken', mode: 'train', title: ['从因特拉肯坐火车出发', 'Take the train from Interlaken'] },
      { place: 'lauterbrunnen', mode: 'visit', title: ['逛劳特布伦嫩瀑布山谷', 'Explore the waterfall valley in Lauterbrunnen'] },
      { place: 'stechelberg', mode: 'cable', title: ['到施特歇尔贝格换乘缆车', 'Transfer to the cable car at Stechelberg'] },
      { place: 'murren', mode: 'visit', title: ['在米伦山村散步', 'Walk through Mürren'], note: ['13:37 的实拍记录了山村里的牛和草坡。', 'The 13:37 photo shows cows on the hillside.'] },
      { place: 'gimmelwald', mode: 'walk', title: ['从米伦步行下到吉梅尔瓦尔德', 'Walk downhill from Mürren to Gimmelwald'], note: ['14:28 在村里留下合照。', 'The group took a photo in the village at 14:28.'] },
      { place: 'lauterbrunnen', mode: 'cable', title: ['下山回劳特布伦嫩换乘', 'Descend and change at Lauterbrunnen'] },
      { place: 'wengen', mode: 'train', title: ['坐高山列车经翁根', 'Take the mountain train via Wengen'] },
      { place: 'kleineScheidegg', mode: 'visit', title: ['到小夏戴克看山口', 'Stop at the Kleine Scheidegg pass'], note: ['17:11 拍下被雾笼罩的山口。', 'The pass was in fog in the 17:11 photo.'] },
      { place: 'grindelwald', mode: 'train', title: ['下到格林德瓦', 'Descend to Grindelwald'], note: ['18:12 在格林德瓦拍照，随后返程。', 'A photo in Grindelwald at 18:12 preceded the trip back.'] },
      { place: 'interlaken', mode: 'train', title: ['晚上回因特拉肯', 'Return to Interlaken in the evening'] },
    ],
  },
  {
    date: '2026-10-10', area: ['采尔马特与苏内加', 'Zermatt & Sunnegga'], heading: ['改去采尔马特，穿过山里的雾', 'Change course for Zermatt and hike above the fog'],
    stops: [
      { place: 'interlaken', mode: 'train', title: ['从因特拉肯出发', 'Leave Interlaken'], note: ['前一晚比较天气后，改走采尔马特。', 'The group opted for Zermatt after comparing forecasts the night before.'] },
      { place: 'zermatt', mode: 'train', title: ['抵达采尔马特', 'Arrive in Zermatt'] },
      { place: 'sunnegga', mode: 'cable', title: ['搭地下缆车上苏内加', 'Take the underground funicular to Sunnegga'] },
      { place: 'sunnegga', mode: 'walk', title: ['往返徒步约三小时', 'Take a roughly three-hour return hike'], note: ['起初在雾里走，后来出了云层，在山上等到马特洪峰露出来。', 'The hike began in fog. Above the clouds, the group caught a view of the Matterhorn.'] },
      { place: 'zermatt', mode: 'visit', title: ['回采尔马特镇上', 'Return to Zermatt village'] },
      { place: 'zermatt', mode: 'visit', title: ['傍晚拍马特洪峰的晚霞', 'Photograph the Matterhorn at dusk'], note: ['地图合并标在采尔马特镇，观景点没有精确记录。', 'The map groups these stops in Zermatt; the exact viewpoint was not recorded.'] },
    ],
  },
  {
    date: '2026-10-11', area: ['布里恩茨湖与采尔马特', 'Lake Brienz & Zermatt'], heading: ['坐船过布里恩茨湖，再回采尔马特', 'Cruise Lake Brienz and return to Zermatt'],
    stops: [
      { place: 'brienz', mode: 'visit', title: ['从布里恩茨开始这一天', 'Start the day in Brienz'] },
      { place: 'lakeBrienz', mode: 'boat', title: ['乘船游布里恩茨湖', 'Cruise on Lake Brienz'], note: ['午前在船上看湖水与两岸。', 'Take in the turquoise water and the shore before midday.'] },
      { place: 'zermatt', mode: 'train', title: ['转火车去采尔马特', 'Transfer to the train for Zermatt'] },
      { place: 'zermatt', mode: 'visit', title: ['从镇上拍教堂与马特洪峰', 'Photograph the church and the Matterhorn'], note: ['18:09 的照片留下了教堂尖塔和远处山峰。', 'The 18:09 photo framed the church spire and the mountain beyond.'] },
      { place: 'zermatt', mode: 'visit', title: ['再拍一次暮色，在镇上过夜', 'Photograph the blue hour and stay overnight'], note: ['这晚住在采尔马特，方便第二天清早起来等天晴。', 'Staying in town made it possible to wait for clear skies early the next morning.'] },
    ],
  },
  {
    date: '2026-10-12', area: ['马特洪峰与菲斯特', 'Matterhorn & First'], heading: ['等马特洪峰出雾，再去菲斯特', 'Wait for the Matterhorn, then head to First'],
    stops: [
      { place: 'zermatt', mode: 'visit', title: ['在采尔马特等山峰出雾', 'Wait for the mountain to emerge in Zermatt'], note: ['07:06 山峰还在雾里，08:25 终于拍到了马特洪峰。', 'The mountain was hidden at 07:06 and visible in the 08:25 photo.'] },
      { place: 'grindelwald', mode: 'train', title: ['坐火车去格林德瓦', 'Take the train to Grindelwald'] },
      { place: 'first', mode: 'cable', title: ['坐缆车上菲斯特', 'Ride the gondola to First'] },
      { place: 'first', mode: 'walk', title: ['在山上逛约两小时，遇到 CEMS 同学', 'Spend about two hours on the mountain and meet CEMS classmates'], note: ['一起拍照，也沿路看了山间倒影。', 'The group took photos together and stopped for mountain reflections on the walk.'] },
      { place: 'grindelwald', mode: 'cable', title: ['坐缆车下到格林德瓦', 'Ride the gondola back down to Grindelwald'] },
      { place: 'zurich', mode: 'train', title: ['回苏黎世后分别返程', 'Return to Zürich, then head home separately'], note: ['到苏黎世后分别搭巴士或航班离开。', 'From Zürich, the travelers continued separately by bus or air.'] },
    ],
  },
]

export const journeyModes: Record<JourneyMode, { label: Localized; icon: 'train' | 'map' | 'pin' | 'compass' }> = {
  train: { label: ['铁路', 'Rail'], icon: 'train' },
  boat: { label: ['乘船', 'Boat'], icon: 'map' },
  cable: { label: ['缆车', 'Cableway'], icon: 'train' },
  walk: { label: ['徒步', 'Walk'], icon: 'compass' },
  visit: { label: ['游览', 'Visit'], icon: 'pin' },
}
