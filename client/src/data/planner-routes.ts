import type { Outline } from '@/utils/agentApi'

export interface PlannerRoute {
  id: string
  title: string
  subtitle: string
  areas: string[]
  imageQuery: string
  pace: string
  audience: string
  tradeoff: string
  source: string
  days: { title: string; places: { name: string; description: string }[]; note: string }[]
}

export const italyAreas = [
  { name: '多洛米蒂', english: 'Dolomites', detail: '山谷、湖泊与高山体验' },
  { name: '罗马', english: 'Rome', detail: '古迹、街区与城市散步' },
  { name: '佛罗伦萨', english: 'Florence', detail: '艺术、建筑与托斯卡纳' },
  { name: '威尼斯', english: 'Venice', detail: '水城、巷道与岛屿' },
  { name: '米兰', english: 'Milan', detail: '建筑、设计与城市生活' },
  { name: '那不勒斯', english: 'Naples', detail: '当地美食与南部海湾' },
  { name: '五渔村', english: 'Cinque Terre', detail: '海岸村落与步道' },
  { name: '西西里', english: 'Sicily', detail: '海岛、古城与地方风味' },
]

// Editorial examples requested by the owner. No invented ratings, classmates or live availability.
export const italyRoutes: PlannerRoute[] = [
  {
    id: 'dolomites-lakes-5', title: '多洛米蒂 · 湖泊与山谷', subtitle: '把东部湖区与西部山谷分段走，不每天来回折返。',
    areas: ['多洛米蒂'], imageQuery: '布拉耶斯湖', pace: '每天一个主体验', audience: '喜欢自然、愿意按天气调整的人',
    tradeoff: '需要规划一次住宿基地转换。高山徒步、缆车、划船仅在实际开放和天气适合时安排；10 月下旬优先核实季节停运。',
    source: 'https://www.suedtirol.info/en/en/experiences-and-events/nature/dolomites',
    days: [
      { title: '抵达东部湖区', places: [{ name: '密苏里纳湖（Lago di Misurina）', description: '以湖畔散步开始，让抵达日留有休息余地。' }], note: '根据成员抵达时间安排，不承诺当天完成长距离徒步。' },
      { title: '把一天留给三峰', places: [{ name: '三峰自然公园（Tre Cime di Lavaredo）', description: '当天只保留一个山地主题，按实际道路、天气和体力选择可达的观景安排。' }], note: '季节性道路、步道和安全条件需单独核实；不可用时改为低海拔行程。' },
      { title: '湖边停留，再换基地', places: [{ name: '布拉耶斯湖（Lago di Braies）', description: '湖畔观景与短程散步；划船仅作季节允许时的备选。' }], note: '下午预留换住宿基地的时间，交通用时待实际路线核实。' },
      { title: '西部山谷的慢一天', places: [{ name: '富纳斯山谷（Val di Funes）', description: '围绕山谷景观安排停留，选择适合当天条件的短程步行。' }], note: '不要把相距较远的高原、山口全部塞入同一天。' },
      { title: '高原备选与返程', places: [{ name: '休斯高原（Alpe di Siusi）', description: '若交通与开放条件允许，选择轻量高原体验；早返程时直接留作下次。' }], note: '以住宿、返程车票和季节运营为先，不安排紧张的赶场。' },
    ],
  },
  {
    id: 'dolomites-west-3', title: '多洛米蒂 · 西部慢游', subtitle: '减少移动，只围绕一个区域，把好天气留给山里。',
    areas: ['多洛米蒂'], imageQuery: '富纳斯山谷', pace: '轻量慢游', audience: '短假期、希望少换酒店的人',
    tradeoff: '不覆盖东部三峰与布拉耶斯湖。山地活动保留天气替代方案，缆车运营需查当天官方公告。',
    source: 'https://www.suedtirol.info/en/en/experiences-and-events/nature/dolomites',
    days: [
      { title: '抵达与山谷散步', places: [{ name: '富纳斯山谷（Val di Funes）', description: '只安排山谷主题，给入住与休息留出空间。' }], note: '按最终住宿位置决定当日交通与可达点位。' },
      { title: '高原主体验', places: [{ name: '休斯高原（Alpe di Siusi）', description: '根据开放、天气和体力选择轻量步行。' }], note: '交通不开放或天气不佳时，保留为低海拔休息日。' },
      { title: '湖边短停与返程', places: [{ name: '卡雷扎湖（Lago di Carezza）', description: '返程方向合适时选择湖边短停，不额外赶远路。' }], note: '不顺路则直接返程；这不是已核实的交通时间表。' },
    ],
  },
  {
    id: 'rome-florence-5', title: '罗马到佛罗伦萨 · 两城五日', subtitle: '把古迹、艺术和地方美食串起来，保留一次跨城移动。',
    areas: ['罗马', '佛罗伦萨'], imageQuery: '佛罗伦萨主教座堂', pace: '均衡城市游', audience: '第一次去意大利、喜欢文化与街区的人',
    tradeoff: '只选择两座城市，不额外赶威尼斯。博物馆与古迹入场需预约，列车班次和票价按实际预订核实。',
    source: 'https://www.italia.it/en/italy/practical-information/how-to-travel-around-italy',
    days: [
      { title: '抵达罗马，街区慢走', places: [{ name: '万神殿（Pantheon）', description: '围绕古城街区开始认识罗马；是否入内按预约决定。' }, { name: '特雷维喷泉（Trevi Fountain）', description: '在城市散步中安排一个短停，给街区和晚餐留白。' }], note: '抵达晚的成员不安排早上的集体项目。' },
      { title: '古罗马主题日', places: [{ name: '罗马斗兽场（Colosseum）', description: '把主要古迹参观作为当天重点，不把多个大型馆藏排在一起。' }], note: '以已预约的入场时段为锚点，再补充周边步行。' },
      { title: '坐火车去佛罗伦萨', places: [{ name: '老桥（Ponte Vecchio）', description: '抵达与入住后再安排河畔散步，缓一缓跨城移动。' }], note: '当天列车与酒店地址尚待确认，不显示编造的班次或价格。' },
      { title: '一座美术馆，一段城市生活', places: [{ name: '乌菲兹美术馆（Uffizi）', description: '按兴趣安排一次主要艺术参观，剩余时间给街巷和餐饮。' }, { name: '佛罗伦萨主教座堂（Florence Cathedral）', description: '在城市步行中欣赏建筑；登顶或内部参观另按预约选择。' }], note: '馆藏参观顺序与开放情况需出行前核实。' },
      { title: '咖啡、散步与返程', places: [{ name: '佛罗伦萨（Florence）', description: '把最后一段时间留给自由散步和返程准备。' }], note: '返程出发前预留行李领取与到站时间。' },
    ],
  },
]

export function isItaly(destination: string): boolean { return /意大利|italy|italia|罗马|米兰|佛罗伦萨|威尼斯|多洛米蒂/i.test(destination) }
export function routeById(id: unknown): PlannerRoute | undefined { return italyRoutes.find(route => route.id === id) }
export function planningContext(goals: string, areas: string[], route?: PlannerRoute, constraints = ''): string {
  return [goals.trim(), areas.length ? '本次选择的城市/地区：' + areas.join('、') + '。优先在这些地区内规划，避免无理由跨区往返。' : '', constraints.trim() ? '补充约束：' + constraints.trim() : '', route ? '用户选择的编辑示例路线（参考框架，结合真实日期、住宿和成员信息调整）：' + route.title + '\n' + route.days.map((day, i) => `第${i + 1}天 ${day.title}：${day.places.map(p => p.name).join(' → ')}。${day.note}`).join('\n') + '\n取舍与限制：' + route.tradeoff : ''].filter(Boolean).join('\n\n')
}

/** Unsaved preview only. The owner has authorized editorial mock routes, not fabricated AI output. */
export function routePreview(route: PlannerRoute, startDate: string): Outline {
  const start = new Date(startDate + 'T12:00:00Z')
  if (!Number.isFinite(start.getTime())) throw new Error('请先确认出发日期')
  return { title: route.title + ' · 示例预览', destination: '意大利', summary: route.subtitle, model: '编辑示例', generated_at: '', city_transport: [], meeting_plan: { summary: '实际生成时将结合成员抵达与离开信息。', members: [], route_hint: '' }, days: route.days.map((day, index) => {
    const date = new Date(start); date.setUTCDate(date.getUTCDate() + index)
    return { date: date.toISOString().slice(0, 10), theme: day.title, weather: { summary: '天气尚未查询', source: 'unavailable' }, places: day.places.map(place => ({ ...place, search_query: place.name, visit_duration: '', tips: '', image_url: null, lat: null, lon: null })), notes: day.note }
  }) }
}
