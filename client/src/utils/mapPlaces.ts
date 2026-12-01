export interface MapPlaceInput {
  name: string
  category?: string
  search_query?: string
  description?: string
}

const diningCategory = /^(food|meal|dining|restaurant|cafe|café|bar|bakery|dessert)$/i
const diningPlace = /餐厅|餐馆|饭店|咖啡馆|咖啡店|小吃店|酒吧|(?:^|[^\p{L}\p{N}])(?:restaurants?|restaurante|ristorante|caf[eé]s?|bistro|brasserie|bakery|tavern)(?=$|[^\p{L}\p{N}])/iu
const dishOrMeal = /小牛肉|薯饼|蛋白霜|奶酪火锅|芝士火锅|传统火锅|拼盘|披萨|意大利面|提拉米苏|早餐|午餐|晚餐|用餐|美食体验|Geschnetzeltes|R[oö]sti|Meringue|Berner\s+Platte|Fondue|Raclette|Pizza|Pasta|Risotto|Strudel|Tiramisu|\b(?:breakfast|lunch|dinner)\b/i
const geographicalPlace = /博物馆|工厂|老城|古城|城堡|广场|教堂|瀑布|步道|山谷|湖泊|火车站|机场|港口|\b(?:museum|factory|old town|castle|square|cathedral|falls|trail|valley|lake|station|airport|harbour|harbor)\b/i

/** Old outlines placed meals in the same array as attractions. Do not invent a region for a meal. */
export function isGeographicMapPlace(point: MapPlaceInput): boolean {
  if (typeof point.category === 'string' && diningCategory.test(point.category)) return false
  if (diningPlace.test(point.name)) return false
  const geographic = geographicalPlace.test(point.name)
  if (!geographic && dishOrMeal.test(point.name)) return false
  if (!geographic && typeof point.search_query === 'string' && diningPlace.test(point.search_query)) return false
  if (!geographic && typeof point.description === 'string' && /(?:是一家|是一间|is an?)\s*[^。.!]{0,35}(?:restaurant|caf[eé]|bakery|餐厅|餐馆|咖啡馆)/i.test(point.description)) return false
  return true
}

/** Short display names retain the full original name in the point details and accessible route label. */
export function mapPlaceLabel(name: string, language = 'zh-CN'): string {
  const value = name.replace(/\s+/g, ' ').trim()
  const match = /^(.+?)\s*[（(]([^）)]+)[）)]\s*$/.exec(value)
  if (!match || !/[\u3400-\u9fff]/u.test(match[1]) || !/[A-Za-z]/.test(match[2])) return value
  if (language === 'en-US' && !/[A-Za-z]/.test(match[1])) return match[2].trim()
  return match[1].trim()
}

/** Use a supplied English name on map overlays without inventing a translation. */
export function englishMapPlaceLabel(point: MapPlaceInput, fallback = 'Place'): string {
  const clean = (name: string) => {
    const label = mapPlaceLabel(name, 'en-US')
    // A mixed proper name such as Wildsee湖 still identifies Wildsee, not Pizol.
    return label.replace(/[\p{Script=Han}]+/gu, '').replace(/[（(][^）)]*[）)]/gu, '').replace(/^[\s·,，:：/\-]+|[\s·,，:：/\-]+$/gu, '').trim()
  }
  const supplied = clean(point.name)
  if (/[\p{Script=Latin}]/u.test(supplied)) return supplied
  const search = point.search_query ? clean(point.search_query) : ''
  return /[\p{Script=Latin}]/u.test(search) ? search : fallback
}
