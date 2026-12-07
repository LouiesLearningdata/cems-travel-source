/**
 * 欧洲主要城市打车资费表（固定常量，不实时拉取）。
 *
 * 为什么是常量：Google Directions 不返回打车费用，而「打车大概多少钱」是旅行中最常被问的问题。
 * 实时计价接口（Bolt/Uber/Freenow）都要商务合作且各国合规不同，短期拿不到；
 * 这里用城市级起步价 + 每公里单价给出区间估算，误差可接受且**永远不会失败**。
 *
 * 沿用 `docs/archive/SPEC-TripPlanning.md` §6.5 固定汇率表的思路：录入/展示时冻结，不随市场波动。
 * 数据来源：各城市官方计价标準的近似值（2026-09 快照）。未命中的城市走兜底行。
 */

export type TripCurrency = 'EUR' | 'GBP' | 'CZK'

export interface TaxiRate {
  /** 城市名（中文或英文，用于包含匹配） */
  city: string
  /** 起步价 */
  base: number
  /** 每公里单价 */
  perKm: number
  /** 计价币种：欧元区用 EUR，英国 GBP，捷克等地用 CZK */
  currency: TripCurrency
  /** 起步价包含的公里数 */
  baseKm: number
}

export const TAXI_RATES: TaxiRate[] = [
  { city: '巴黎', base: 2.6, perKm: 1.15, currency: 'EUR', baseKm: 0 },
  { city: 'Paris', base: 2.6, perKm: 1.15, currency: 'EUR', baseKm: 0 },
  { city: '罗马', base: 3.0, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: 'Rome', base: 3.0, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: '巴塞罗那', base: 2.5, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: 'Barcelona', base: 2.5, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: '马德里', base: 2.5, perKm: 1.05, currency: 'EUR', baseKm: 0 },
  { city: 'Madrid', base: 2.5, perKm: 1.05, currency: 'EUR', baseKm: 0 },
  { city: '柏林', base: 3.3, perKm: 1.2, currency: 'EUR', baseKm: 0 },
  { city: 'Berlin', base: 3.3, perKm: 1.2, currency: 'EUR', baseKm: 0 },
  { city: '慕尼黑', base: 3.7, perKm: 1.3, currency: 'EUR', baseKm: 0 },
  { city: 'Munich', base: 3.7, perKm: 1.3, currency: 'EUR', baseKm: 0 },
  { city: '阿姆斯特丹', base: 3.4, perKm: 2.0, currency: 'EUR', baseKm: 0 },
  { city: 'Amsterdam', base: 3.4, perKm: 2.0, currency: 'EUR', baseKm: 0 },
  { city: '米兰', base: 3.5, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: 'Milan', base: 3.5, perKm: 1.1, currency: 'EUR', baseKm: 0 },
  { city: '维也纳', base: 3.8, perKm: 1.2, currency: 'EUR', baseKm: 0 },
  { city: 'Vienna', base: 3.8, perKm: 1.2, currency: 'EUR', baseKm: 0 },
  { city: '布拉格', base: 60, perKm: 28, currency: 'CZK', baseKm: 0 },
  { city: 'Prague', base: 60, perKm: 28, currency: 'CZK', baseKm: 0 },
  { city: '伦敦', base: 3.2, perKm: 1.6, currency: 'GBP', baseKm: 0 },
  { city: 'London', base: 3.2, perKm: 1.6, currency: 'GBP', baseKm: 0 },
]

const DEFAULT_RATE: TaxiRate = { city: '其他欧洲城市', base: 3.0, perKm: 1.2, currency: 'EUR', baseKm: 0 }

/** 按城市名猜资费（中英文都支持） */
export function taxiRateFor(city?: string): TaxiRate {
  const name = (city ?? '').trim()
  if (!name) return DEFAULT_RATE
  return TAXI_RATES.find((r) => name.includes(r.city) || r.city.includes(name)) ?? DEFAULT_RATE
}

const SYMBOL: Record<TripCurrency, string> = { EUR: '€', GBP: '£', CZK: 'Kč' }

/**
 * 打车费用估算：给一个区间（±15%），因为路况/夜间加价/机场附加费都无法预知。
 * @returns 形如 "€8-12" 的字符串；距离过小返回起步价文案
 */
export function estimateTaxiFare(distanceMeters: number, city?: string): string {
  const rate = taxiRateFor(city)
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return ''
  const km = Math.max(0, distanceMeters / 1000 - rate.baseKm)
  const raw = rate.base + km * rate.perKm
  const low = Math.round(raw * 0.85)
  const high = Math.round(raw * 1.15)
  const symbol = SYMBOL[rate.currency]
  return low === high ? `${symbol}${low}` : `${symbol}${low}-${high}`
}
