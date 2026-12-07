/**
 * Exchange universities a new user can pick during onboarding. Picking one fills the exchange
 * city, country and IANA time zone, so availability, the three travel circles and trip times are
 * all computed in the right zone. Schools outside this list can still be searched on the map.
 *
 * Source: the 33 CEMS member schools (cems.org/academic-members/school-list, checked 2026-12-05). Add a school by copying one line;
 * `aliases` are lower-case short names a student may type.
 */
export interface ExchangeSchool {
  id: string
  name: string
  zh: string
  aliases: string[]
  city: string
  countryCode: string
  timeZone: string
  /** City centre, used when the map lookup for the city does not answer. */
  latitude: number
  longitude: number
}

export const exchangeSchools: ExchangeSchool[] = [
  { id: 'unisg', name: 'University of St.Gallen (HSG)', zh: '圣加仑大学', aliases: ['hsg', 'unisg', 'st gallen', 'st. gallen', '圣加仑'], city: 'St. Gallen', countryCode: 'CH', timeZone: 'Europe/Zurich', latitude: 47.4245, longitude: 9.3767 },
  { id: 'wu', name: 'WU Vienna University of Economics and Business', zh: '维也纳经济大学', aliases: ['wu', 'wu wien', 'wu vienna', '维也纳经济'], city: 'Vienna', countryCode: 'AT', timeZone: 'Europe/Vienna', latitude: 48.2082, longitude: 16.3738 },
  { id: 'bocconi', name: 'Università Bocconi', zh: '博科尼大学', aliases: ['bocconi', '博科尼'], city: 'Milan', countryCode: 'IT', timeZone: 'Europe/Rome', latitude: 45.4642, longitude: 9.19 },
  { id: 'hec', name: 'HEC Paris', zh: '巴黎高等商学院', aliases: ['hec', 'hec paris'], city: 'Paris', countryCode: 'FR', timeZone: 'Europe/Paris', latitude: 48.8566, longitude: 2.3522 },
  { id: 'esade', name: 'ESADE Business School', zh: 'ESADE 商学院', aliases: ['esade'], city: 'Barcelona', countryCode: 'ES', timeZone: 'Europe/Madrid', latitude: 41.3874, longitude: 2.1686 },
  { id: 'cbs', name: 'Copenhagen Business School', zh: '哥本哈根商学院', aliases: ['cbs', 'copenhagen business school'], city: 'Copenhagen', countryCode: 'DK', timeZone: 'Europe/Copenhagen', latitude: 55.6761, longitude: 12.5683 },
  { id: 'sse', name: 'Stockholm School of Economics', zh: '斯德哥尔摩经济学院', aliases: ['sse', 'handels'], city: 'Stockholm', countryCode: 'SE', timeZone: 'Europe/Stockholm', latitude: 59.3293, longitude: 18.0686 },
  { id: 'nhh', name: 'NHH Norwegian School of Economics', zh: '挪威经济学院', aliases: ['nhh'], city: 'Bergen', countryCode: 'NO', timeZone: 'Europe/Oslo', latitude: 60.3913, longitude: 5.3221 },
  { id: 'aalto', name: 'Aalto University School of Business', zh: '阿尔托大学商学院', aliases: ['aalto'], city: 'Espoo', countryCode: 'FI', timeZone: 'Europe/Helsinki', latitude: 60.2055, longitude: 24.6559 },
  { id: 'lse', name: 'London School of Economics and Political Science (LSE)', zh: '伦敦政治经济学院', aliases: ['lse', '伦敦政经'], city: 'London', countryCode: 'GB', timeZone: 'Europe/London', latitude: 51.5074, longitude: -0.1278 },
  { id: 'rsm', name: 'Rotterdam School of Management, Erasmus University', zh: '鹿特丹管理学院', aliases: ['rsm', 'erasmus'], city: 'Rotterdam', countryCode: 'NL', timeZone: 'Europe/Amsterdam', latitude: 51.9244, longitude: 4.4777 },
  { id: 'cologne', name: 'University of Cologne', zh: '科隆大学', aliases: ['cologne', 'uni köln', 'uni koeln', '科隆'], city: 'Cologne', countryCode: 'DE', timeZone: 'Europe/Berlin', latitude: 50.9375, longitude: 6.9603 },
  { id: 'lsm', name: 'Louvain School of Management (UCLouvain)', zh: '鲁汶管理学院', aliases: ['lsm', 'uclouvain'], city: 'Louvain-la-Neuve', countryCode: 'BE', timeZone: 'Europe/Brussels', latitude: 50.6681, longitude: 4.6118 },
  { id: 'corvinus', name: 'Corvinus University of Budapest', zh: '布达佩斯考文纽斯大学', aliases: ['corvinus', '考文纽斯'], city: 'Budapest', countryCode: 'HU', timeZone: 'Europe/Budapest', latitude: 47.4979, longitude: 19.0402 },
  { id: 'sgh', name: 'SGH Warsaw School of Economics', zh: '华沙经济学院', aliases: ['sgh'], city: 'Warsaw', countryCode: 'PL', timeZone: 'Europe/Warsaw', latitude: 52.2297, longitude: 21.0122 },
  { id: 'vse', name: 'Prague University of Economics and Business (VŠE)', zh: '布拉格经济大学', aliases: ['vse', 'všе', 'vše'], city: 'Prague', countryCode: 'CZ', timeZone: 'Europe/Prague', latitude: 50.0755, longitude: 14.4378 },
  { id: 'nova', name: 'Nova School of Business and Economics', zh: '新里斯本大学商学院', aliases: ['nova', 'nova sbe'], city: 'Lisbon', countryCode: 'PT', timeZone: 'Europe/Lisbon', latitude: 38.7223, longitude: -9.1393 },
  { id: 'ucd', name: 'UCD Michael Smurfit Graduate Business School', zh: '都柏林大学斯墨菲商学院', aliases: ['ucd', 'smurfit'], city: 'Dublin', countryCode: 'IE', timeZone: 'Europe/Dublin', latitude: 53.3498, longitude: -6.2603 },
  { id: 'koc', name: 'Koç University', zh: '科克大学', aliases: ['koc', 'koç'], city: 'Istanbul', countryCode: 'TR', timeZone: 'Europe/Istanbul', latitude: 41.0082, longitude: 28.9784 },
  { id: 'tsinghua', name: 'Tsinghua University School of Economics and Management', zh: '清华大学经济管理学院', aliases: ['tsinghua', 'thu', '清华'], city: 'Beijing', countryCode: 'CN', timeZone: 'Asia/Shanghai', latitude: 39.9042, longitude: 116.4074 },
  { id: 'hkust', name: 'HKUST Business School', zh: '香港科技大学商学院', aliases: ['hkust', 'ust', '港科大'], city: 'Hong Kong', countryCode: 'HK', timeZone: 'Asia/Hong_Kong', latitude: 22.3193, longitude: 114.1694 },
  { id: 'nus', name: 'NUS Business School', zh: '新加坡国立大学商学院', aliases: ['nus', '新国立'], city: 'Singapore', countryCode: 'SG', timeZone: 'Asia/Singapore', latitude: 1.3521, longitude: 103.8198 },
  { id: 'keio', name: 'Keio University', zh: '庆应义塾大学', aliases: ['keio', '庆应'], city: 'Tokyo', countryCode: 'JP', timeZone: 'Asia/Tokyo', latitude: 35.6762, longitude: 139.6503 },
  { id: 'korea', name: 'Korea University Business School', zh: '高丽大学商学院', aliases: ['korea university', 'kubs', '高丽'], city: 'Seoul', countryCode: 'KR', timeZone: 'Asia/Seoul', latitude: 37.5665, longitude: 126.978 },
  { id: 'iimc', name: 'Indian Institute of Management Calcutta', zh: '印度管理学院加尔各答分校', aliases: ['iim calcutta', 'iimc'], city: 'Kolkata', countryCode: 'IN', timeZone: 'Asia/Kolkata', latitude: 22.5726, longitude: 88.3639 },
  { id: 'sydney', name: 'The University of Sydney Business School', zh: '悉尼大学商学院', aliases: ['usyd', 'sydney'], city: 'Sydney', countryCode: 'AU', timeZone: 'Australia/Sydney', latitude: -33.8688, longitude: 151.2093 },
  { id: 'ivey', name: 'Ivey Business School, Western University', zh: '毅伟商学院', aliases: ['ivey'], city: 'London (Ontario)', countryCode: 'CA', timeZone: 'America/Toronto', latitude: 42.9849, longitude: -81.2453 },
  { id: 'fgv', name: 'FGV EAESP', zh: '巴西瓦加斯基金会圣保罗商学院', aliases: ['fgv', 'eaesp'], city: 'São Paulo', countryCode: 'BR', timeZone: 'America/Sao_Paulo', latitude: -23.5505, longitude: -46.6333 },
  { id: 'cornell', name: 'Cornell SC Johnson College of Business', zh: '康奈尔大学约翰逊商学院', aliases: ['cornell', 'johnson', '康奈尔'], city: 'Ithaca', countryCode: 'US', timeZone: 'America/New_York', latitude: 42.444, longitude: -76.5019 },
  { id: 'auc', name: 'Onsi Sawiris School of Business, The American University in Cairo', zh: '开罗美国大学商学院', aliases: ['auc', 'american university in cairo', '开罗美国大学'], city: 'Cairo', countryCode: 'EG', timeZone: 'Africa/Cairo', latitude: 30.0444, longitude: 31.2357 },
  { id: 'uai', name: 'Universidad Adolfo Ibáñez', zh: '阿道夫伊瓦涅斯大学', aliases: ['uai', 'adolfo ibanez', 'adolfo ibáñez'], city: 'Santiago', countryCode: 'CL', timeZone: 'America/Santiago', latitude: -33.4489, longitude: -70.6693 },
  { id: 'uct', name: 'University of Cape Town Graduate School of Business', zh: '开普敦大学商学院', aliases: ['uct', 'uct gsb', 'cape town', '开普敦'], city: 'Cape Town', countryCode: 'ZA', timeZone: 'Africa/Johannesburg', latitude: -33.9249, longitude: 18.4241 },
  { id: 'uniandes', name: 'Universidad de los Andes School of Management', zh: '安第斯大学管理学院', aliases: ['uniandes', 'los andes'], city: 'Bogotá', countryCode: 'CO', timeZone: 'America/Bogota', latitude: 4.711, longitude: -74.0721 },
]

const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s.,()'’-]+/g, ' ').trim()

/** Finds the school a student typed or picked, by full name (English or Chinese) or short name. */
export function findExchangeSchool(text: string): ExchangeSchool | null {
  const value = fold(text)
  if (!value) return null
  return exchangeSchools.find(s => fold(s.name) === value || fold(s.zh) === value || s.aliases.some(a => fold(a) === value)) ?? null
}
