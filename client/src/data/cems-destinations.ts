export type DestinationId = 'barcelona' | 'swiss' | 'vienna'
export type TravelTheme = 'all' | 'culture' | 'nature' | 'weekend'
export interface StarterDay { title: string; places: string[]; note: string }
export interface CemsDestination {
  id: DestinationId
  name: string
  english: string
  country: string
  kind: '城市指南' | '国家专题'
  image: string
  imageAlt: string
  photoCredit: string
  photoUrl: string
  headline: string
  description: string
  themes: Exclude<TravelTheme, 'all'>[]
  tags: string[]
  coverage: string[]
  readiness: 'ready' | 'preparing'
  source: string
  days: StarterDay[]
}
// import.meta.env 仅在 Vite 环境存在；Node 测试直读时退回到根路径
const asset = (name: string) => (import.meta.env?.BASE_URL || '/') + 'brand/' + name

// Public editorial starter material. These are not user posts or verified
// classmate accounts. A destination is discoverable only with actual guide
// text and a route; adding a geography record never highlights it by itself.
export const cemsDestinations: CemsDestination[] = [
  {
    id: 'barcelona', name: '巴塞罗那', english: 'Barcelona', country: '西班牙', kind: '城市指南',
    image: asset('barcelona.jpg'), imageAlt: '从奎尔公园望向巴塞罗那的暮色与城市天际线',
    photoCredit: 'Unsplash', photoUrl: 'https://unsplash.com/photos/barcelona-at-dusk-seen-from-park-guell-W8tw8v0e0uM',
    headline: '把高迪、海风和小巷，装进一个周末。',
    description: '从高迪建筑到哥特区的街巷，再给海边留一个傍晚。先有一份有方向的起步路线，再把想去的地方排进自己的日程。',
    themes: ['culture', 'weekend'], tags: ['建筑漫步', '城市海风', '周末短途'], coverage: ['巴塞罗那市区'],
    readiness: 'ready', source: '平台编辑 · 起步参考',
    days: [
      { title: '高迪的光与城市漫步', places: ['圣家堂', '格拉西亚大道', '米拉之家'], note: '把建筑参观集中在一天，具体进场时段由你预约后再调整。' },
      { title: '老城、街巷与海风', places: ['哥特区', '老城漫步', '巴塞罗内塔海滨'], note: '给街巷和休息留白；海边行程可根据当天的天气调整。' },
      { title: '把最后一天留给远眺', places: ['奎尔公园', '格拉西亚街区'], note: '这一天安排较少，给离开城市的交通和临时发现留出空间。' },
    ],
  },
  {
    id: 'swiss', name: '瑞士', english: 'Switzerland', country: '瑞士', kind: '国家专题',
    image: asset('swiss.jpg'), imageAlt: '瑞士劳特布伦嫩山谷中的小镇、山峦与瀑布',
    photoCredit: 'Unsplash', photoUrl: 'https://unsplash.com/photos/green-mountains-and-houses-during-daytime-bvSLu1Lew3Y',
    headline: '把城市的节奏，换成山谷的风。',
    description: '卢塞恩、因特拉肯与劳特布伦嫩。围绕湖山和铁路整理一段慢一点的旅行，让车窗外的风景也成为行程的一部分。',
    themes: ['nature'], tags: ['湖山风景', '铁路旅行', '留白慢游'],
    coverage: ['卢塞恩', '因特拉肯', '劳特布伦嫩'], readiness: 'ready', source: '平台编辑 · 起步参考',
    days: [
      { title: '在卢塞恩慢下来', places: ['卢塞恩老城', '卡佩尔桥', '湖畔漫步'], note: '先安排城市内的步行，把抵达和入住时间留在计划里。' },
      { title: '从湖边到山间', places: ['卢塞恩', '因特拉肯'], note: '这是跨城移动日。列车和住宿确定后，再决定当天还能安排多少游览。' },
      { title: '把一天留给山谷', places: ['因特拉肯', '劳特布伦嫩山谷'], note: '山地行程受天气与季节影响较大；出发前核对交通和开放情况。' },
      { title: '轻松返程', places: ['因特拉肯', '返程交通'], note: '按实际出发车站或机场预留时间，避免把山地活动排在紧张的返程之前。' },
    ],
  },
  {
    id: 'vienna', name: '维也纳', english: 'Vienna', country: '奥地利', kind: '城市指南',
    image: asset('vienna.jpg'), imageAlt: '维也纳圣斯蒂芬大教堂与老城天际线',
    photoCredit: 'Unsplash', photoUrl: 'https://images.unsplash.com/photo-1516550893923-42d28e5677af?auto=format&fit=crop&w=1400&q=85',
    headline: '在艺术与咖啡之间，给周末留点空白。',
    description: '一段城市漫步，一次美术馆参观，再找一家咖啡馆坐一会儿。用两天的框架，安排属于自己的维也纳周末。',
    themes: ['culture', 'weekend'], tags: ['艺术与建筑', '咖啡馆', '周末短途'],
    coverage: ['维也纳市区'], readiness: 'ready', source: '平台编辑 · 起步参考',
    days: [
      { title: '从老城走进城市日常', places: ['圣斯蒂芬大教堂周边', '老城漫步', '咖啡馆'], note: '按兴趣选择是否参观建筑内部，给散步和休息留出弹性。' },
      { title: '艺术与宫殿的半日选择', places: ['美术馆或美泉宫', '城市漫步'], note: '按预约和兴趣选择主要参观点，不必为了填满一天同时赶完所有地点。' },
    ],
  },
]

export function findDestination(id: unknown): CemsDestination | undefined {
  return cemsDestinations.find(d => d.id === id)
}
export function hasReadyGuide(destination: CemsDestination): boolean {
  return destination.readiness === 'ready' && !!destination.description && destination.days.length > 0
}
export const readyDestinations = cemsDestinations.filter(hasReadyGuide)
export function starterBrief(destination: CemsDestination): string {
  return '以这份平台编辑起步路线为参考，请按我的实际日期、预算与兴趣调整，不要假设已经完成预订。\n' +
    destination.days.map((day, i) => '第 ' + (i + 1) + ' 天：' + day.title + '（' + day.places.join(' → ') + '）。' + day.note).join('\n')
}
