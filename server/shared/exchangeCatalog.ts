// Scheduled airports condensed from OurAirports (public domain), retrieved 2026-11-18.
// https://ourairports.com/data/
import rawAirports from './exchangeAirports.json'
import { kmBetween } from './travel.js'
import type { IdeaAirport, IdeaPoint, IdeaSource } from './exchangeIdeas.js'
import type { OnboardingProfile } from './onboarding.js'

type Interest = OnboardingProfile['interests'][number]
export interface CityCandidate extends IdeaPoint {
  name: string
  country: string
  rail?: string
  zh?: string
  tags?: Interest[]
  character?: [zh: string, en: string]
  sights?: readonly string[]
}
export function cityKey({name, country}: Pick<CityCandidate, 'name' | 'country'>) {
  return country + ':' + name.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

// This vocabulary describes destinations, independently of the student's school.
// Transport eligibility always comes from a route connecting the current base.
export const exchangeCities: CityCandidate[] = [
  { name: 'St. Gallen', zh: '圣加仑', country: 'CH', latitude: 47.424, longitude: 9.377, rail: 'St. Gallen' },
  { name: 'Vienna', zh: '维也纳', country: 'AT', latitude: 48.208, longitude: 16.374, rail: 'Wien Hbf' },
  { name: 'London', zh: '伦敦', country: 'GB', latitude: 51.507, longitude: -0.128, rail: 'London', tags: ['cities','culture','events'], sights: ['British Museum', 'Tower of London'] },
  { name: 'Manchester', zh: '曼彻斯特', country: 'GB', latitude: 53.480, longitude: -2.242, rail: 'Manchester Piccadilly', tags: ['cities','culture','events'], sights: ['John Rylands Research Institute and Library', 'Science and Industry Museum'] },
  { name: 'Edinburgh', zh: '爱丁堡', country: 'GB', latitude: 55.954, longitude: -3.189, rail: 'Edinburgh Waverley', tags: ['cities','culture','nature'], sights: ['Edinburgh Castle', 'National Museum of Scotland'] },
  { name: 'Bristol', zh: '布里斯托', country: 'GB', latitude: 51.454, longitude: -2.588, rail: 'Bristol Temple Meads', tags: ['cities','culture'], sights: ['Clifton Suspension Bridge', 'Brunel’s SS Great Britain'] },
  { name: 'Reykjavík', zh: '雷克雅未克', country: 'IS', latitude: 64.146, longitude: -21.940, tags: ['nature','coast','cities'], sights: ['Hallgrímskirkja', 'Harpa Concert Hall'] },
  { name: 'Lucerne', zh: '卢塞恩', country: 'CH', latitude: 47.050, longitude: 8.310, rail: 'Luzern', tags: ['nature','cities','culture'], character: ['木桥、湖岸和山景都在步行范围内。想轻松一点，可以沿湖慢慢走，再挑一个室内馆。', 'Wooden bridges, lakefront walks and mountain views are close together. Pair an easy lakeside walk with a museum.'], sights: ['Chapel Bridge', 'Swiss Museum of Transport'] },
  { name: 'Chur', zh: '库尔', country: 'CH', latitude: 46.853, longitude: 9.530, rail: 'Chur', tags: ['nature','cities','culture'], character: ['从莱茵河谷坐进山城，走走小巷和拱廊。有余裕可以去看格劳宾登的地方艺术。', 'Ride through the Rhine valley into an Alpine town of alleys and arcades. Leave time for art from Graubünden.'], sights: ['Chur Cathedral', 'Bündner Kunstmuseum'] },
  { name: 'Munich', zh: '慕尼黑', country: 'DE', latitude: 48.138, longitude: 11.575, rail: 'München Hbf', tags: ['cities','culture','events'], character: ['从玛利亚广场认识巴伐利亚的老城，再选一个博物馆。大部分时间可以留给市区步行。', 'Start with the Bavarian old town around Marienplatz, then choose a museum. The centre is easy to explore on foot.'], sights: ['Marienplatz', 'Deutsches Museum'] },
  { name: 'Zurich', zh: '苏黎世', country: 'CH', latitude: 47.376, longitude: 8.542, rail: 'Zürich HB', tags: ['culture','cities'], character: ['沿利马特河穿过老城，找一处高地看屋顶，再去看展。', 'Follow the Limmat through the old town, look out over the rooftops and take in an exhibition.'], sights: ['Lindenhof', 'Kunsthaus Zürich'] },
  { name: 'Konstanz', zh: '康斯坦茨', country: 'DE', latitude: 47.660, longitude: 9.175, rail: 'Konstanz', tags: ['nature','cities'], character: ['博登湖和老城离车站很近，适合把一天留给港口和小巷。', 'Lake Constance and the old town are steps from the station. Spend the day around the harbour and lanes.'], sights: ['Imperia Statue', 'Konstanz Minster'] },
  { name: 'Basel', zh: '巴塞尔', country: 'CH', latitude: 47.559, longitude: 7.588, rail: 'Basel SBB', tags: ['culture','cities'], character: ['沿莱茵河散步，再进城看收藏丰富的艺术馆。', 'Stroll along the Rhine and spend the rest of the day with Basel’s art collections.'], sights: ['Basel Minster', 'Kunstmuseum Basel'] },
  { name: 'Bern', zh: '伯尔尼', country: 'CH', latitude: 46.948, longitude: 7.447, rail: 'Bern', tags: ['culture','cities'], sights: ['Zytglogge', 'Zentrum Paul Klee'] },
  { name: 'Salzburg', zh: '萨尔茨堡', country: 'AT', latitude: 47.798, longitude: 13.045, rail: 'Salzburg Hbf', tags: ['nature','cities','culture'], character: ['山脚下的老城很适合步行，过河看花园，登城堡看山和屋顶。', 'Cross the river to the gardens, then climb to the fortress for views over roofs and mountains.'], sights: ['Fortress Hohensalzburg', 'Mirabell Palace'] },
  { name: 'Graz', zh: '格拉茨', country: 'AT', latitude: 47.071, longitude: 15.439, rail: 'Graz Hbf', tags: ['culture','cities'], character: ['有红屋顶的老城，也有大胆的当代建筑。上城堡山后，可以顺路去河边看展。', 'Look over the red roofs from Schlossberg, then head down to the river for striking contemporary architecture.'], sights: ['Schlossberg Graz', 'Kunsthaus Graz'] },
  { name: 'Bratislava', zh: '布拉迪斯拉发', country: 'SK', latitude: 48.148, longitude: 17.108, rail: 'Bratislava hlavná stanica', tags: ['culture','cities'], sights: ['Bratislava Castle', 'Blue Church Bratislava'] },
  { name: 'Brno', zh: '布尔诺', country: 'CZ', latitude: 49.195, longitude: 16.607, rail: 'Brno hlavní nádraží', tags: ['culture','cities'], sights: ['Špilberk Castle', 'Villa Tugendhat'] },
  { name: 'Budapest', zh: '布达佩斯', country: 'HU', latitude: 47.498, longitude: 19.040, rail: 'Budapest Keleti', tags: ['culture','cities'], sights: ['Fisherman’s Bastion', 'Hungarian Parliament Building'] },
  { name: 'Lille', zh: '里尔', country: 'FR', latitude: 50.636, longitude: 3.063, rail: 'Lille Flandres', tags: ['culture','cities'], character: ['里尔老城的砖墙、石板街和广场适合步行。天气不好时，可以把时间留给美术馆。', 'Explore the old town’s brick façades, cobbled lanes and squares on foot. The fine arts museum is a good indoor stop.'], sights: ['Grand Place Lille', 'Palais des Beaux-Arts de Lille'] },
  { name: 'Seville', zh: '塞维利亚', country: 'ES', latitude: 37.389, longitude: -5.985, tags: ['culture','cities'], character: ['看安达卢西亚的庭院、瓷砖和宫殿。把王宫和老城放在一起逛，再沿河散步。', 'Discover Andalusian courtyards, tilework and palaces. Pair the royal palace with the old town, then walk along the river.'], sights: ['Royal Alcázar of Seville', 'Plaza de España Seville'] },
  { name: 'Porto', zh: '波尔图', country: 'PT', latitude: 41.149, longitude: -8.611, rail: 'Porto Campanhã', tags: ['culture','coast','cities'], character: ['沿杜罗河看两岸层层叠叠的老城，从铁桥走到对岸，可以换一个角度看城市。', 'See the old town climbing both sides of the Douro and cross the iron bridge for a different view.'], sights: ['Luís I Bridge', 'São Bento Station'] },
  { name: 'Rome', zh: '罗马', country: 'IT', latitude: 41.895, longitude: 12.483, rail: 'Roma Termini', tags: ['culture','cities'], character: ['古罗马遗址、巴洛克广场和街巷各有一段故事。需要预约的遗址适合先挑时间。', 'Explore ancient ruins, Baroque squares and lanes with different stories. Check times for archaeological sites with timed entry.'], sights: ['Colosseum', 'Pantheon Rome'] },
  { name: 'Montreal', zh: '蒙特利尔', country: 'CA', latitude: 45.501, longitude: -73.568, tags: ['culture','cities'], character: ['在老港和石板街之间看城市的法语历史，再登皇家山看天际线。', 'Explore the city’s French-speaking history around the old port, then climb Mount Royal for a skyline view.'], sights: ['Mount Royal Park', 'Notre-Dame Basilica of Montreal'] },
  { name: 'Madrid', zh: '马德里', country: 'ES', latitude: 40.416, longitude: -3.704, rail: 'Madrid Puerta de Atocha', tags: ['culture','cities','events'], character: ['可以把一天留给普拉多的绘画和丽池公园。其余时间沿广场、街巷慢慢走，市内以步行和地铁为主。', 'Pair paintings at the Prado with a walk through Retiro Park. Explore the other squares and neighbourhoods by foot and metro.'], sights: ['Museo del Prado', 'El Retiro Park'] },
  { name: 'Athens', zh: '雅典', country: 'GR', latitude: 37.984, longitude: 23.728, tags: ['culture','cities'], character: ['把卫城遗址和博物馆放在一起看，能理解石柱、雕塑和老城之间的关系。', 'Visit the Acropolis and its museum together to make sense of the ruins, sculpture and the surrounding old town.'], sights: ['Acropolis of Athens', 'Acropolis Museum'] },
  { name: 'Lisbon', zh: '里斯本', country: 'PT', latitude: 38.723, longitude: -9.139, rail: 'Lisboa Santa Apolónia', tags: ['coast','cities','culture'], character: ['老城坡道、观景台和河边是三种不同的体验。把阿尔法玛和贝伦分开走，会从容一些。', 'Old-town hills, viewpoints and the waterfront each have a different rhythm. Give Alfama and Belém separate outings.'], sights: ['Belém Tower', 'Miradouro de Santa Luzia'] },
  { name: 'Barcelona', zh: '巴塞罗那', country: 'ES', latitude: 41.384, longitude: 2.171, rail: 'Barcelona Sants', tags: ['coast','cities','culture'], character: ['高迪建筑和海滨都值得留时间。把需要预约的建筑安排在前，再用街区漫步填空档。', 'Save time for Gaudí’s architecture and the waterfront. Plan around timed entry, then explore neighbourhoods on foot.'], sights: ['Sagrada Família', 'Park Güell'] },
  { name: 'Halifax', zh: '哈利法克斯', country: 'CA', latitude: 44.647, longitude: -63.574, tags: ['coast','cities','culture'], character: ['沿大西洋港口看海事历史，从海滨步道走到山上的星形堡垒。想去更远的海岸，可以另留一天。', 'Discover Atlantic maritime history along the harbour and climb to the star-shaped Citadel. Leave another day for the coast beyond the city.'], sights: ['Halifax Citadel National Historic Site', 'Maritime Museum of the Atlantic'] },
  { name: 'Santa Maria', zh: '圣玛丽亚 · 萨尔岛', country: 'CV', latitude: 16.598, longitude: -22.906, tags: ['coast','nature'], character: ['萨尔岛南端以沙滩和海风为特色。住在圣玛丽亚方便步行，去岛内盐湖再查当地接驳。', 'Stay in walkable Santa Maria for beach time and ocean breezes. Check local transport for the salt pans inland.'], sights: ['Santa Maria Pier', 'Pedra de Lume Salt Crater'] },
  { name: 'Dubai', zh: '迪拜', country: 'AE', latitude: 25.204, longitude: 55.271, tags: ['cities','culture'], character: ['老城海湾和现代天际线可以分开探索。用地铁安排市区，跨区给接驳留余量。', 'Explore the historic creek and the modern skyline separately. Use the metro for the city and leave time for transfers.'], sights: ['Al Fahidi Historical Neighbourhood', 'Burj Khalifa'] },
  { name: 'Abu Dhabi', zh: '阿布扎比', country: 'AE', latitude: 24.454, longitude: 54.377, tags: ['cities','culture'], sights: ['Louvre Abu Dhabi', 'Sheikh Zayed Grand Mosque'] },
  { name: 'Doha', zh: '多哈', country: 'QA', latitude: 25.285, longitude: 51.532, tags: ['cities','culture'], sights: ['Museum of Islamic Art Doha', 'Souq Waqif'] },
  { name: 'Delhi', zh: '德里', country: 'IN', latitude: 28.614, longitude: 77.209, tags: ['cities','culture'], sights: ['Humayun’s Tomb', 'Qutb Minar'] },
  { name: 'Tokyo', zh: '东京', country: 'JP', latitude: 35.681, longitude: 139.767, rail:'Tokyo Station', tags: ['culture','cities'], character:['从寺院、老街一路逛到现代街区。城市跨度大，可以按街区安排每天的路线。','Explore old streets and temples alongside modern neighbourhoods. Group each day around an area of this large city.'], sights:['Sensō-ji', 'Tokyo National Museum'] },
  { name: 'Odawara', zh: '小田原', country: 'JP', latitude: 35.255, longitude: 139.153, rail:'Odawara Station', tags: ['culture','cities'], character:['从车站步行到小田原城，看护城河和城墙，再去海边走走。','Walk from the station to Odawara Castle and its moats, then explore the coast.'], sights:['Odawara Castle','Odawara Castle Park'] },
  { name: 'Atami', zh: '热海', country: 'JP', latitude: 35.096, longitude: 139.073, rail:'Atami Station', tags: ['coast','culture','nature'], character:['海边山城适合把半天留给海岸步道，另外半天看庭园、旧宅或山上的美术馆。','Pair a coastal walk in this hillside town with gardens, a historic villa or an art museum.'], sights:['Kiunkaku','MOA Museum of Art'] },
  { name: 'Kyoto', zh: '京都', country: 'JP', latitude: 35.012, longitude: 135.768, rail:'Kyoto Station', tags: ['culture','cities'], character:['神社、寺院和老街可以按片区走。一天可以先选东山和祇园，给步行留时间。','Group shrines, temples and historic streets by district. Higashiyama and Gion make a manageable day on foot.'], sights:['Kiyomizu-dera','Yasaka Shrine'] },
  { name: 'Naha', zh: '那霸 · 冲绳', country: 'JP', latitude: 26.213, longitude: 127.681, tags: ['coast','culture'], character:['从首里了解琉球的历史，再沿海岸与老街走走。想去离岛可以另留一整天。','Discover Ryukyu history in Shuri, then explore the coast and old streets. Set aside a separate day for outlying islands.'], sights:['Shurijo Castle Park','Naminoue Shrine'] },
  { name: 'Singapore', zh: '新加坡', country: 'SG', latitude: 1.352, longitude: 103.820, tags: ['nature','cities','culture'], character:['海湾步道、植物园和历史街区彼此风格不同。用地铁串联两三个片区。','Explore the waterfront, gardens and historic neighbourhoods. The metro connects the main areas.'], sights:['Gardens by the Bay','National Gallery Singapore'] },
  { name: 'Bangkok', zh: '曼谷', country: 'TH', latitude: 13.757, longitude: 100.502, tags: ['culture','cities'], character:['用河船和轨道交通把老城、寺院和现代市区串起来。给渡船和换乘留一点时间。','Use river ferries and rail to link the old town, temples and modern districts. Allow time for transfers.'], sights:['The Grand Palace','Wat Arun'] },
  { name: 'Santa Cruz de Tenerife', zh:'圣克鲁斯 · 特内里费', country:'ES', latitude:28.463, longitude:-16.251, tags:['coast','nature'], character:['逛圣克鲁斯的海岸和棕榈园，再抽一天上泰德火山。山路接驳和天气值得提前查。','Pair Santa Cruz’s seafront and palm garden with a day on Mount Teide. Check mountain transport and weather before heading up.'], sights:['Auditorio de Tenerife','Palmetum of Santa Cruz de Tenerife'] },
  { name: 'Las Palmas de Gran Canaria', zh:'拉斯帕尔马斯 · 大加那利岛', country:'ES', latitude:28.124, longitude:-15.432, tags:['coast','culture'], character:['在老城贝格塔看历史建筑，再到拉斯坎特拉斯海滩沿海步行。','Explore the historic streets of Vegueta, then follow the seafront at Las Canteras.'], sights:['Casa de Colón','Playa de Las Canteras'] },
  { name: 'Funchal', zh:'丰沙尔 · 马德拉', country:'PT', latitude:32.651, longitude:-16.909, tags:['coast','nature','cities'], character:['从老城走到海边，也可以坐缆车去蒙特的庭园。想上山徒步，记得核对步道开放。','Walk from the old town to the waterfront, or take the cable car to Monte’s gardens. Check trail openings for mountain hikes.'], sights:['Monte Palace Madeira','Madeira Botanical Garden'] },
  { name: 'Arrecife', zh:'阿雷西费 · 兰萨罗特', country:'ES', latitude:28.960, longitude:-13.548, tags:['coast','culture'], sights:['Castillo de San Gabriel','Charco de San Ginés'] },
  { name: 'Cairo', zh:'开罗', country:'EG', latitude:30.044, longitude:31.235, tags:['culture','cities'], character:['吉萨金字塔和老城区适合分开安排。市区横跨尼罗河，给跨区交通多留一点时间。','Give the Giza pyramids and historic Cairo separate outings. Allow time for cross-city transport along the Nile.'], sights:['Giza Necropolis','National Museum of Egyptian Civilization'] },
  { name: 'Hurghada', zh:'赫尔格达', country:'EG', latitude:27.258, longitude:33.812, tags:['coast','nature'], character:['红海海岸适合留几天看海和探索海洋生物，出海活动要看当地风浪。','Spend a few days by the Red Sea and explore its marine life. Check local sea conditions before boat trips.'], sights:['Hurghada Marina','Hurghada Grand Aquarium'] },
  { name: 'Tbilisi', zh:'第比利斯', country:'GE', latitude:41.715, longitude:44.794, tags:['culture','cities'], character:['从硫磺浴区走到老城的木阳台巷弄，再上纳里卡拉一带俯看库拉河。','Explore the sulfur-bath district and the old city’s wooden balconies, then head uphill for a view over the Kura River.'], sights:['Abanotubani','Narikala Fortress'] },
]

const otherRailCities: [string, string, number, number, string][] = [
  ['Interlaken','CH',46.69,7.86,'Interlaken Ost'],['Geneva','CH',46.204,6.143,'Genève'],['Lausanne','CH',46.52,6.63,'Lausanne'],
  ['Innsbruck','AT',47.27,11.39,'Innsbruck Hbf'],['Linz','AT',48.305,14.289,'Linz Hbf'],['Bregenz','AT',47.501,9.742,'Bregenz'],
  ['Stuttgart','DE',48.778,9.179,'Stuttgart Hbf'],['Freiburg im Breisgau','DE',47.997,7.845,'Freiburg (Breisgau) Hbf'],['Nuremberg','DE',49.453,11.077,'Nürnberg Hbf'],['Heidelberg','DE',49.409,8.694,'Heidelberg Hbf'],['Cologne','DE',50.937,6.96,'Köln Hbf'],['Frankfurt am Main','DE',50.111,8.682,'Frankfurt (Main) Hbf'],['Dresden','DE',51.051,13.737,'Dresden Hbf'],['Leipzig','DE',51.341,12.376,'Leipzig Hbf'],['Hamburg','DE',53.55,9.992,'Hamburg Hbf'],['Berlin','DE',52.521,13.413,'Berlin Hbf'],
  ['Paris','FR',48.857,2.352,'Paris'],['Strasbourg','FR',48.574,7.750,'Strasbourg'],['Reims','FR',49.259,4.032,'Reims'],['Lille','FR',50.636,3.063,'Lille Flandres'],['Rouen','FR',49.442,1.10,'Rouen Rive Droite'],['Lyon','FR',45.764,4.836,'Lyon Part Dieu'],['Avignon','FR',43.948,4.805,'Avignon Centre'],['Marseille','FR',43.297,5.371,'Marseille Saint-Charles'],['Bordeaux','FR',44.838,-0.58,'Bordeaux Saint Jean'],['Nice','FR',43.71,7.262,'Nice Ville'],
  ['London','GB',51.507,-0.128,'London'],['Oxford','GB',51.752,-1.258,'Oxford'],['Bath','GB',51.381,-2.359,'Bath Spa'],['Cambridge','GB',52.204,0.121,'Cambridge'],['York','GB',53.96,-1.08,'York'],['Brighton','GB',50.823,-0.137,'Brighton'],['Edinburgh','GB',55.954,-3.189,'Edinburgh Waverley'],
  ['Utrecht','NL',52.091,5.121,'Utrecht Centraal'],['Rotterdam','NL',51.924,4.477,'Rotterdam Centraal'],['Amsterdam','NL',52.373,4.893,'Amsterdam Centraal'],['Antwerp','BE',51.221,4.403,'Antwerpen-Centraal'],['Bruges','BE',51.21,3.225,'Brugge'],['Ghent','BE',51.055,3.722,'Gent-Sint-Pieters'],['Brussels','BE',50.849,4.352,'Bruxelles-Central'],
  ['Milan','IT',45.464,9.19,'Milano Centrale'],['Como','IT',45.81,9.086,'Como San Giovanni'],['Bergamo','IT',45.699,9.671,'Bergamo'],['Verona','IT',45.439,10.994,'Verona Porta Nuova'],['Turin','IT',45.069,7.686,'Torino Porta Nuova'],['Bologna','IT',44.494,11.342,'Bologna Centrale'],['Florence','IT',43.773,11.256,'Firenze Santa Maria Novella'],['Rome','IT',41.895,12.483,'Roma Termini'],['Naples','IT',40.84,14.252,'Napoli Centrale'],
  ['Girona','ES',41.984,2.822,'Girona'],['Tarragona','ES',41.118,1.252,'Tarragona'],['Toledo','ES',39.859,-4.025,'Toledo'],['Valencia','ES',39.472,-0.376,'Valencia Joaquín Sorolla'],['Segovia','ES',40.948,-4.117,'Segovia Guiomar'],['Porto','PT',41.149,-8.611,'Porto Campanhã'],['Coimbra','PT',40.209,-8.429,'Coimbra-B'],['Prague','CZ',50.088,14.421,'Praha hlavní nádraží'],['Kraków','PL',50.064,19.939,'Kraków Główny'],['Warsaw','PL',52.229,21.012,'Warszawa Centralna'],['Malmö','SE',55.605,13.003,'Malmö Centralstation'],['Copenhagen','DK',55.676,12.568,'København H'],
]
exchangeCities.push(...otherRailCities.filter(([name,country])=>!exchangeCities.some(city=>city.name===name&&city.country===country))
  .map(([name,country,latitude,longitude,rail]) => ({name,country,latitude,longitude,rail})))

export const airportIndex = (rawAirports as [string, string, string, number, number, boolean][]).map(
  ([code, city, country, latitude, longitude, large]) => ({ code, city, country, latitude, longitude, large }),
)
export type IndexedAirport = typeof airportIndex[number]
export const airportByCode = new Map(airportIndex.map(airport => [airport.code, airport]))
export function nearbyAirports(base: IdeaPoint) {
  const ranked = airportIndex.map(airport => ({ airport, distance: kmBetween(base, airport) }))
    .filter(item => item.distance <= 210).sort((a,b) => a.distance-b.distance)
  const large = ranked.filter(item => item.airport.large)
  return [...new Set([...ranked.slice(0, 2), ...large.slice(0, 3)])].slice(0, 5).map(item => item.airport)
}
export function cityCandidate(name: string, country: string): CityCandidate | undefined {
  const key=cityKey({name,country})
  return exchangeCities.find(city => city.country===country && (cityKey(city)===key ||
    [city.zh,city.rail].some(alias=>alias && cityKey({name:alias,country})===key) ||
    city.name==='St. Gallen' && ['ch:sankt gallen','ch:st gallen'].includes(key)))
}
export function nearbyRailCities(base: IdeaPoint, interests: Interest[]) {
  return exchangeCities.filter(city => city.rail).map(city => ({ city, distance: kmBetween(base, city) }))
    .filter(({distance}) => distance >= 25 && distance < 365)
    .sort((a, b) => {
      const score = (x: typeof a) => (x.city.character ? 70 : 0) + (x.city.tags?.filter(tag => interests.includes(tag)).length || 0) * 25 - Math.abs(105 - x.distance) / 2
      return score(b) - score(a)
    }).map(({city}) => city)
}

// The values below are published route references, never booking availability.
// They are keyed by airport so anyone who can reach the same airport can use them.
export interface PublishedFlight {
  from: string
  to: string
  minutes: number
  label: string
  url: string
  city?: string
  months?: number[]
  checkedAt?: string
}
export const publishedFlights: PublishedFlight[] = [
  { from: 'ZRH', to: 'LGW', minutes: 100, label: 'SWISS', url: 'https://www.swiss.com/lhg/gb/en/o-d/cy-cy/zurich-london', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'EDI', minutes: 145, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-edinburgh', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'MAN', minutes: 130, label: 'SWISS', url: 'https://www.swiss.com/lhg/gb/en/o-d/cy-cy/zurich-manchester', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'BRS', minutes: 115, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-bristol', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'KEF', minutes: 245, label: 'SWISS', url: 'https://www.swiss.com/lhg/is/en/o-d/cy-cy/zurich-reykjavik', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'MAD', minutes: 145, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-madrid' },
  { from: 'ZRH', to: 'ATH', minutes: 160, label: 'SWISS', url: 'https://www.swiss.com/lhg/gr/en/o-d/cy-cy/zurich-athens' },
  { from: 'ZRH', to: 'LIS', minutes: 180, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-lisbon' },
  { from: 'ZRH', to: 'DUB', minutes: 150, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-dublin' },
  { from: 'ZRH', to: 'OPO', minutes: 165, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-porto' },
  { from: 'ZRH', to: 'TOS', minutes: 225, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-tromso', checkedAt: '2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'ARN', minutes: 155, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-stockholm', checkedAt: '2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'CPH', minutes: 110, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-copenhagen', checkedAt: '2026-11-22T00:00:00Z' },
  { from: 'ZRH', to: 'OSL', minutes: 150, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-oslo' },
  { from: 'ZRH', to: 'TFS', minutes: 245, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/ch/en/destinations/tenerife.html' },
  { from: 'ZRH', to: 'FNC', minutes: 255, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/ch/en/destinations/madeira.html' },
  { from: 'ZRH', to: 'CAI', minutes: 240, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/zurich-cairo' },
  { from: 'ZRH', to: 'LPA', minutes: 245, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/ch/en/destinations/gran-canaria.html' },
  { from: 'ZRH', to: 'HRG', minutes: 265, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/ch/en/fly/flight-information/timetable.html?destination=HRG' },
  { from: 'ZRH', to: 'TBS', minutes: 260, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/gb/en/fly/flight-information/timetable.html?destination=TBS', months:[1,3,4,5,6,7,8,9,10,11,12] },
  { from: 'ZRH', to: 'SID', minutes: 385, label: 'Edelweiss', url: 'https://www.flyedelweiss.com/at/en/fly/flight-information/timetable.html?destination=SID', city:'Santa Maria', months:[1,2,3,11,12], checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'GVA', to: 'LHR', minutes: 110, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/geneva-london', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'GVA', to: 'LIS', minutes: 160, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/geneva-lisbon' },
  { from: 'GVA', to: 'OPO', minutes: 145, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/geneva-porto' },
  { from: 'GVA', to: 'CAI', minutes: 240, label: 'SWISS', url: 'https://www.swiss.com/lhg/ch/en/o-d/cy-cy/geneva-cairo' },
  { from: 'VIE', to: 'ATH', minutes: 130, label: 'Austrian Airlines', url: 'https://www.austrian.com/lhg/at/en/o-d/cy-cy/vienna-athens' },
  { from: 'VIE', to: 'LHR', minutes: 150, label: 'Austrian Airlines', url: 'https://www.austrian.com/lhg/at/en/o-d/cy-cy/vienna-london', checkedAt:'2026-11-22T00:00:00Z' },
  { from: 'VIE', to: 'BCN', minutes: 140, label: 'Austrian Airlines', url: 'https://www.austrian.com/lhg/at/en/o-d/cy-cy/vienna-barcelona' },
  { from: 'VIE', to: 'DXB', minutes: 330, label: 'Emirates', url: 'https://www.emirates.com/english/destinations/vie/dxb/flights-from-vienna-to-dubai/' },
  { from: 'VIE', to: 'TFS', minutes: 320, label: 'Austrian Airlines', url: 'https://www.austrian.com/lhg/at/en/o-d/cy-cy/vienna-tenerife' },
  { from: 'VIE', to: 'KEF', minutes: 260, label: 'Austrian Airlines', url: 'https://www.austrian.com/lhg/at/en/o-d/cy-cy/vienna-reykjavik' },
  { from: 'CDG', to: 'SVQ', minutes: 150, label: 'Vueling', url: 'https://www.vueling.com/en/flights-from-paris-to-seville' },
  { from: 'ORY', to: 'OPO', minutes: 135, label: 'Vueling', url: 'https://www.vueling.com/fr/vols-de-paris-a-porto', city:'Porto' },
  { from: 'ORY', to: 'FCO', minutes: 120, label: 'Vueling', url: 'https://www.vueling.com/fr/vols-de-paris-a-rome' },
  { from: 'ORY', to: 'TFS', minutes: 260, label: 'Transavia', url: 'https://www.transavia.com/aeroports/fr-be/aeroport-de-paris-orly/paris-tenerife' },
  { from: 'ORY', to: 'LPA', minutes: 255, label: 'Transavia', url: 'https://www.transavia.com/aeroports/fr-fr/aeroport-de-paris-orly/paris-las-palmas' },
  { from: 'ORY', to: 'ACE', minutes: 240, label: 'Transavia', url: 'https://www.transavia.com/aeroports/fr-fr/aeroport-de-paris-orly/paris-lanzarote' },
  { from: 'HND', to: 'OKA', minutes: 165, label: 'Japan Airlines', url: 'https://www.jal.co.jp/ch/en/guide-to-japan/destinations/articles/okinawa/sustainable-development-goals.html' },
  { from: 'HND', to: 'HKG', minutes: 315, label: 'Japan Airlines', url: 'https://www.jal.co.jp/jp/en/info/2026/inter/east-asia/second/' },
  { from: 'HND', to: 'MNL', minutes: 300, label: 'Japan Airlines', url: 'https://www.jal.co.jp/jp/en/info/2026/inter/asia/second/' },
]
export const checkedOn = '2026-11-18T00:00:00Z'
const railTimetables: Record<string, [string,string]> = {
  CH:['SBB','https://www.sbb.ch/en'], AT:['ÖBB','https://www.oebb.at/en/'], FR:['SNCF','https://www.sncf-connect.com/en-en/'],
  DE:['DB','https://int.bahn.de/en'], IT:['Trenitalia','https://www.trenitalia.com/en.html'], ES:['Renfe','https://www.renfe.com/es/en'],
  GB:['National Rail','https://www.nationalrail.co.uk/'], NL:['NS','https://www.ns.nl/en'],
  BE:['SNCB','https://www.belgiantrain.be/en'], PT:['CP','https://www.cp.pt/passageiros/en'],
  CZ:['ČD','https://www.cd.cz/en/'], PL:['PKP','https://www.intercity.pl/en/'],
}
export function railOperator(country: string): IdeaSource | undefined {
  const row = railTimetables[country]
  return row ? {label:row[0],url:row[1],checkedAt:checkedOn} : undefined
}
export const publicAirport = ({code,city,latitude,longitude}: IndexedAirport): IdeaAirport => ({code,city,latitude,longitude})
const marketByAirport:Record<string,string> = { ATH:'Athens',YHZ:'Halifax',YUL:'Montreal',AUH:'Abu Dhabi',NRT:'Tokyo',HND:'Tokyo',GMP:'Seoul',
  ICN:'Seoul',LHR:'London',LGW:'London',EDI:'Edinburgh',MAN:'Manchester',BRS:'Bristol',CDG:'Paris',ORY:'Paris',FCO:'Rome',KEF:'Reykjavík',MLA:'Valletta',BKK:'Bangkok',SIN:'Singapore',
  EWR:'New York',JFK:'New York',MXP:'Milan',BVA:'Beauvais',VIE:'Vienna',MUC:'Munich',GVA:'Geneva',
  TFS:'Santa Cruz de Tenerife',LPA:'Las Palmas de Gran Canaria',FNC:'Funchal',ACE:'Arrecife',CAI:'Cairo',TBS:'Tbilisi',HRG:'Hurghada',HKG:'Hong Kong',MNL:'Manila',OSL:'Oslo',ARN:'Stockholm',CPH:'Copenhagen',TOS:'Tromsø' }
export const flightMarketName = (airport: IndexedAirport) => marketByAirport[airport.code] || airport.city.split('/')[0].trim()
