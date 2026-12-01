/**
 * 当地交通出行方案的工具函数：
 *   - 把「地点顺序」与 AI 给出的交通路段（segments）对齐（from/to 名称弱匹配）
 *   - 交通方式的图标与文案渲染（列表 / 地图连线标签共用）
 *
 * 说明：AI 可能给出的 from/to 与 places 名称不完全一致（简写、加后缀），
 * 因此这里做「归一化 + 互相包含」的弱匹配，匹配不到则保持为空（不编造）。
 */
import type { TransportSegment } from '@/utils/agentApi'

/** 名称归一化：去空白/全角括号/常见后缀，便于弱匹配 */
export function normalizePlaceName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[\s·・,，.。()（）[\]【】"'“”‘’]/g, '')
    .replace(/(景区|景点|博物馆|公园|广场|机场|火车站|站|镇|村|宫|寺|教堂|大教堂|塔|城堡|山谷|峡谷|地下城)$/g, '')
}

function nameMatch(a: string, b: string): boolean {
  const na = normalizePlaceName(a)
  const nb = normalizePlaceName(b)
  if (!na || !nb) return false
  return na === nb || na.includes(nb) || nb.includes(na)
}

/**
 * 把 segments 对齐到「地点列表」：返回长度 = places.length 的数组，
 * 第 i 项表示「第 i 个地点 → 第 i+1 个地点」的路段（最后一站为 null）。
 */
export function alignSegments(
  placeNames: string[],
  segments: TransportSegment[] | undefined | null
): (TransportSegment | null)[] {
  if (!placeNames.length) return []
  const list = (segments || []).filter((s) => s && (s.mode || s.line || s.duration))
  const result: (TransportSegment | null)[] = new Array(Math.max(placeNames.length - 1, 0)).fill(null)
  if (!list.length || result.length === 0) return result

  // 1) 优先按 from/to 精确（弱）匹配
  for (let i = 0; i < result.length; i++) {
    const from = placeNames[i]
    const to = placeNames[i + 1]
    const hit = list.find((s) => nameMatch(s.from || '', from) && nameMatch(s.to || '', to))
    if (hit) result[i] = hit
  }
  // 2) 其次按目标地匹配（起点可能被 AI 省略）
  for (let i = 0; i < result.length; i++) {
    if (result[i]) continue
    const hit = list.find((s) => nameMatch(s.to || '', placeNames[i + 1]))
    if (hit) result[i] = hit
  }
  // 3) 兜底：按顺序对位（AI 给了等量的路段但名称没对上）
  const filled = result.filter(Boolean).length
  if (filled === 0 && list.length >= result.length) {
    for (let i = 0; i < result.length; i++) result[i] = list[i]
  }
  return result
}

const MODE_ICON: Record<string, string> = {
  步行: '🚶',
  地铁: '🚇',
  有轨电车: '🚊',
  电车: '🚊',
  公交: '🚌',
  巴士: '🚌',
  轮渡: '⛴️',
  渡轮: '⛴️',
  船: '⛴️',
  缆车: '🚡',
  索道: '🚡',
  火车: '🚆',
  高铁: '🚄',
  出租车: '🚕',
  打车: '🚕',
  包车: '🚐',
  自驾: '🚗',
  自行车: '🚲',
  飞机: '✈️',
}

/** 交通方式 → emoji（未识别时给通用图标） */
export function transportIcon(mode: string): string {
  const m = (mode || '').trim()
  if (!m) return '🧭'
  for (const [key, icon] of Object.entries(MODE_ICON)) {
    if (m.includes(key)) return icon
  }
  return '🧭'
}

/** 路段主标题：如「地铁 M2」「T1 有轨电车」 */
export function segmentTitle(seg: TransportSegment | null | undefined): string {
  if (!seg) return ''
  const mode = (seg.mode || '').trim()
  const line = (seg.line || '').trim()
  if (mode && line && !line.includes(mode) && !mode.includes(line)) return `${mode} ${line}`
  return mode || line
}

/** 路段副信息：时长 · 票价 */
export function segmentMeta(seg: TransportSegment | null | undefined): string {
  if (!seg) return ''
  return [seg.duration, seg.fare].map((s) => (s || '').trim()).filter(Boolean).join(' · ')
}

/** 一行式路段描述（地图连线标签/时间轴用）：🚇 地铁 M2 · 约12分钟 · €1.7 */
export function segmentLabel(seg: TransportSegment | null | undefined, withIcon = true): string {
  if (!seg) return ''
  const title = segmentTitle(seg)
  const meta = segmentMeta(seg)
  const icon = withIcon ? `${transportIcon(seg.mode)} ` : ''
  return [icon + title, meta].filter((s) => s && s.trim()).join(' · ')
}

/**
 * 交换当天两个地点的顺序，并尽量保留交通方案：
 * 路段以「目的地」为锚（A→B 的路段属于 B），地点交换后把路段的起点改写为新的前一个地点。
 * 注意：自动重排只保证文案自洽，交通工具/耗时可能仍需 AI 复核（调用方可提示用户）。
 */
export function swapPlacesKeepingTransport(
  day: { places: { name: string }[]; transport?: { segments: TransportSegment[] } | null },
  i: number,
  j: number
): void {
  const n = day.places.length
  if (i === j || i < 0 || j < 0 || i >= n || j >= n) return

  const names = day.places.map((p) => p.name)
  const aligned = alignSegments(names, day.transport?.segments)
  const byDest = new Map<string, TransportSegment>()
  aligned.forEach((seg, idx) => {
    if (seg && names[idx + 1]) byDest.set(names[idx + 1], seg)
  })

  const tmp = day.places[i]
  day.places[i] = day.places[j]
  day.places[j] = tmp

  const transport = day.transport
  if (!transport || byDest.size === 0) return
  const rebuilt: TransportSegment[] = []
  for (let k = 1; k < day.places.length; k++) {
    const dest = day.places[k].name
    const seg = byDest.get(dest)
    if (seg) rebuilt.push({ ...seg, from: day.places[k - 1].name, to: dest })
  }
  transport.segments = rebuilt
}
