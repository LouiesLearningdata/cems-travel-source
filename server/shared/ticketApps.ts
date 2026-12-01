/**
 * Verified ticket apps for France and Germany: which official app to buy in, why it saves money,
 * and what an account needs. Static, sourced data — the agent recommends and links; the traveller
 * registers in the operator's own app (verification codes, passwords and terms stay with them).
 * Re-check every entry against its sources when `verifiedAt` is older than about a month.
 */
export type TicketAppId = 'sncf-connect' | 'idfm' | 'db-navigator' | 'bvg' | 'sbb' | 'oebb' | 'wienmobil' | 'renfe' | 'tmb'
export type TicketCountry = 'FR' | 'DE' | 'CH' | 'AT' | 'ES'
export type TicketCity = 'paris' | 'berlin' | 'vienna' | 'barcelona'
export interface Bilingual { zh: string; en: string }
export interface TicketApp {
  id: TicketAppId
  name: string
  operator: string
  country: TicketCountry
  scope: 'rail' | 'city'
  covers: Bilingual
  savings: Bilingual[]
  /** Can you just tap a contactless bank card instead of using the app? */
  payment: {
    verdict: 'app-needed' | 'tap-partly' | 'tap'
    text: Bilingual
  }
  account: {
    /** What a new account asks for, in signup order. */
    fields: Bilingual
    /** Whether you can buy without an account. */
    guest: Bilingual
    /** A problem worth solving before departure, if any. */
    pitfall?: Bilingual
  }
  web: string
  ios: string
  android: string
  sources: { title: string; url: string }[]
  verifiedAt: string
}
export interface TicketAppAdvice {
  app: TicketApp
  role: 'buy' | 'compare' | 'city'
  reason: Bilingual
}

export const TICKET_APPS: Record<TicketAppId, TicketApp> = {
  'sncf-connect': {
    id: 'sncf-connect', name: 'SNCF Connect', operator: 'SNCF Voyageurs', country: 'FR', scope: 'rail',
    covers: { zh: 'TGV INOUI、OUIGO、Intercités、TER 等法国火车票', en: 'French trains: TGV INOUI, OUIGO, Intercités, TER' },
    savings: [
      { zh: '12–27 岁可办 Carte Avantage Jeune（49 €/年），TGV INOUI、Intercités、TER 约 7 折；官方说约 3 次往返回本', en: 'Ages 12–27: Carte Avantage Jeune (€49/yr) gives about 30% off TGV INOUI, Intercités and TER; SNCF says it pays off by the 3rd return trip' },
      { zh: '提前购票通常更便宜，可在 App 里设置降价提醒（需登录）', en: 'Booking early is usually cheaper; set a price alert in the app (needs an account)' },
    ],
    payment: { verdict: 'app-needed', text: { zh: '城际火车不能上车刷卡，要提前在 App、官网或车站售票机买票', en: 'No tapping on board for intercity trains — buy in the app, online or at a station machine first' } },
    account: {
      fields: { zh: '邮箱 → 邮箱验证码 → 设置密码和姓名（Mon Identifiant SNCF）', en: 'Email → email code → password and name (Mon Identifiant SNCF)' },
      guest: { zh: '可以不登录购票，但降价提醒、优惠卡自动带入需要账号', en: 'You can book without logging in; price alerts and saved discount cards need an account' },
    },
    web: 'https://www.sncf-connect.com/',
    ios: 'https://apps.apple.com/app/id343889987',
    android: 'https://play.google.com/store/apps/details?id=com.vsct.vsc.mobile.horaireetresa.android',
    sources: [
      { title: 'SNCF Connect · Carte Avantage Jeune', url: 'https://www.sncf-connect.com/train/carte-abonnement-train/jeune' },
      { title: 'SNCF Connect · Compte client', url: 'https://www.sncf-connect.com/fr/aide/mon-compte-client' },
    ],
    verifiedAt: '2026-11-21',
  },
  idfm: {
    id: 'idfm', name: 'Île-de-France Mobilités', operator: 'Île-de-France Mobilités', country: 'FR', scope: 'city',
    covers: { zh: '巴黎及法兰西岛的地铁、RER、公交、有轨电车，手机直接当票', en: 'Paris region metro, RER, bus and tram — the phone is the ticket' },
    savings: [
      { zh: '待一整周可买 Navigo Semaine 周票，坐得多比单张票划算（需账号）', en: 'Staying a full week: Navigo Semaine weekly pass beats single tickets if you ride a lot (needs an account)' },
      { zh: '在 App 里买单程票比直接刷银行卡便宜：地铁刷卡 3.35 €，其中含 0.80 € 附加费（2026 年价格）', en: 'App tickets are cheaper than tapping a bank card: a metro card tap costs €3.35, including a €0.80 surcharge (2026 fares)' },
      { zh: '手机 NFC 直接刷，不用排队买实体卡', en: 'Tap your NFC phone — no queue for a physical card' },
    ],
    payment: { verdict: 'tap-partly', text: { zh: '公交可以直接刷非接触银行卡；地铁从 2027 年起逐步支持（目前只有 14 号线奥利机场出口），RER 预计要到 2030 年左右。坐地铁和 RER 还是要用 App 或实体票。', en: 'Buses accept a contactless bank card; the metro follows from 2027 (today only the line 14 Orly exit) and RER around 2030. For metro and RER, use the app or a ticket.' } },
    account: {
      fields: { zh: '手机号 → 短信 6 位验证码 → 人机验证 → 邮件激活链接 → 设置密码；电子 Navigo 周/月票另需生日和照片', en: 'Mobile number → 6-digit SMS code → captcha → email activation link → password; a digital Navigo pass also needs birth date and photo' },
      guest: { zh: '单程票可不登录购买（官方建议登录以保留购票凭证）；Navigo 周票/月票必须登录', en: 'Single tickets work without logging in (login recommended for receipts); Navigo weekly/monthly passes require an account' },
      pitfall: { zh: '只接受注册表单所列国家的手机号，号码不在列表里就要落地后再注册。手机需支持 NFC。出发前先试注册。', en: 'Only mobile numbers from the countries listed in the form work — otherwise you can only register after arriving. Needs an NFC phone. Try signing up before you leave.' },
    },
    web: 'https://www.iledefrance-mobilites.fr/',
    ios: 'https://apps.apple.com/fr/app/id484527651',
    android: 'https://play.google.com/store/apps/details?id=com.applidium.vianavigo',
    sources: [
      { title: 'IDFM · Acheter des titres avec l’app', url: 'https://www.iledefrance-mobilites.fr/aide-et-contacts/telephone/comment-acheter-titres-de-transport-appli' },
      { title: 'IDFM · Créer mon compte Connect', url: 'https://www.iledefrance-mobilites.fr/aide-et-contacts/iledefrance-mobilites-connect/comment-creer-mon-compte' },
      { title: 'IDFM · Valider avec sa carte bancaire', url: 'https://www.iledefrance-mobilites.fr/actualites/valider-transports-carte-bancaire-ile-de-france' },
      { title: 'Service-Public · Carte bancaire dans les transports', url: 'https://www.service-public.gouv.fr/particuliers/actualites/A18938' },
    ],
    verifiedAt: '2026-11-21',
  },
  'db-navigator': {
    id: 'db-navigator', name: 'DB Navigator', operator: 'Deutsche Bahn', country: 'DE', scope: 'rail',
    covers: { zh: 'ICE、IC/EC 及德国区域火车，也卖大部分跨境火车票', en: 'ICE, IC/EC and German regional trains, plus most cross-border trains' },
    savings: [
      { zh: 'Sparpreis / Super Sparpreis 越早买越便宜，名额卖完就涨价', en: 'Sparpreis / Super Sparpreis fares are cheapest early and rise as they sell out' },
      { zh: '在德国待满一个月、主要坐区域车和市内交通时，Deutschlandticket（2026 年 63 €/月）可能更划算；不含 ICE/IC', en: 'Staying a month on regional trains and city transit: the Deutschlandticket (€63/month in 2026) may be cheaper; ICE/IC not included' },
    ],
    payment: { verdict: 'app-needed', text: { zh: '火车上不能刷卡买票，要提前在 App、官网或车站售票机买', en: 'You cannot tap or buy on board — get the ticket in the app, online or at a station machine first' } },
    account: {
      fields: { zh: '邮箱 + 密码（至少 12 位）→ 邮件 6 位验证码；买国际票时才需要填生日', en: 'Email + password (12+ characters) → 6-digit email code; birth date only for international tickets' },
      guest: { zh: '能否不注册直接购票，各方说法不一，待核实；注册只需几分钟', en: 'Whether you can book as a guest is unclear (to verify); signing up takes a few minutes' },
    },
    web: 'https://www.bahn.de/',
    ios: 'https://apps.apple.com/app/id343555245',
    android: 'https://play.google.com/store/apps/details?id=de.hafas.android.db',
    sources: [
      { title: 'DB · Sparpreis', url: 'https://www.bahn.de/angebot/sparpreis-flexpreis/sparpreis' },
      { title: 'DB · Datenschutz Kundenkonto', url: 'https://www.bahn.de/datenschutz/datenschutz-kundenkonto' },
      { title: 'DB · E-Mail bestätigen', url: 'https://www.bahn.de/faq/neu-registriert-wie-meine-e-mail-adresse-bestaetigen-verifizieren' },
    ],
    verifiedAt: '2026-11-21',
  },
  bvg: {
    id: 'bvg', name: 'BVG Tickets', operator: 'BVG', country: 'DE', scope: 'city',
    covers: { zh: '柏林 U-Bahn、S-Bahn、公交、有轨电车：单程票、24 小时票、Deutschlandticket', en: 'Berlin U-Bahn, S-Bahn, bus and tram: single, 24-hour and Deutschlandticket' },
    savings: [
      { zh: 'App 票和纸质票同价；坐车次数多时买 4 次票（4-Fahrten-Karte）或 24 小时票更省', en: 'App and paper tickets cost the same; the 4-trip ticket or a 24-hour ticket saves money if you ride often' },
    ],
    payment: { verdict: 'tap-partly', text: { zh: '没有刷卡进站：坐地铁和 S-Bahn 要先在 App 或售票机买票。公交可以在司机处用非接触银行卡买票，但不是每张卡都能用。“刷卡即乘”预计 2029 年才上线。', en: 'There is no tap-in: buy U-Bahn and S-Bahn tickets in the app or at a machine first. On buses you can buy from the driver with a contactless card, but not every card works. Tap-to-ride is planned for 2029.' } },
    account: {
      fields: { zh: '姓名 + 邮箱 + 密码（BVG 统一账号）', en: 'Name + email + password (one BVG account)' },
      guest: { zh: '用 Apple Pay / Google Pay / PayPal 快速购票时会直接带入付款账户里的信息；不注册能否购票待核实', en: 'Express checkout with Apple Pay / Google Pay / PayPal fills your details from that wallet; buying without an account is unconfirmed' },
      pitfall: { zh: '网页版只能登录，新账号要在 App 里注册，出发前先装好', en: 'The website only offers login — new accounts are created in the app, so install it before you go' },
    },
    web: 'https://www.bvg.de/de/abos-und-tickets/alle-apps/ticket-app',
    ios: 'https://apps.apple.com/app/id1232772818',
    android: 'https://play.google.com/store/apps/details?id=de.bvg.ticket',
    sources: [
      { title: 'BVG · Ticket-App', url: 'https://www.bvg.de/de/abos-und-tickets/alle-apps/ticket-app' },
      { title: 'BVG · App-Anmeldung', url: 'https://www.bvg.de/de/deutschlandticket/app-anmeldung' },
      { title: 'BVG · Bargeldlos im Bus', url: 'https://www.bvg.de/de/service-und-kontakt/bargeldlos-im-bus' },
    ],
    verifiedAt: '2026-11-21',
  },

  sbb: {
    id: 'sbb', name: 'SBB Mobile', operator: 'SBB CFF FFS', country: 'CH', scope: 'rail',
    covers: { zh: '瑞士全国火车、公交、有轨电车和大部分船与缆车，一个 App 全包', en: 'Swiss trains, buses, trams and most boats and lifts — one app for all' },
    savings: [
      { zh: 'Supersaver 特价票：部分车次最多 5 折，不需要半价卡也能买', en: 'Supersaver tickets: up to 50% off on selected trains, no Half Fare Travelcard needed' },
      { zh: '待得久就办半价卡 Half Fare Travelcard（16–24 岁 120 CHF/年，25 岁以上 190 CHF/年，2026 年 12 月 12 日前的价格），大部分票价减半；注意会自动续费', en: 'Staying a while: the Half Fare Travelcard (CHF 120/yr ages 16–24, CHF 190/yr 25+, prices until 12 Dec 2026) halves most fares — it renews automatically' },
      { zh: 'EasyRide：上车前滑动签到、下车签退，App 当天自动按最划算的票价结算', en: 'EasyRide: swipe to check in and out; the app charges the best fare for the day' },
    ],
    payment: { verdict: 'app-needed', text: { zh: '不能直接刷银行卡乘车，要提前在 App 或售票机买票，或者用 EasyRide 签到', en: 'No tapping a bank card to ride — buy in the app or at a machine first, or check in with EasyRide' } },
    account: {
      fields: { zh: 'SwissPass 账号；使用 EasyRide 还要绑定付款方式', en: 'A SwissPass login; EasyRide also needs a saved payment method' },
      guest: { zh: '能否不登录购票待核实', en: 'Whether you can buy without logging in is unconfirmed' },
      pitfall: { zh: '半价卡是自动续费的长期合同，不用了要记得取消', en: 'The Half Fare Travelcard is an open-ended contract that renews automatically — cancel it if you won’t need it' },
    },
    web: 'https://www.sbb.ch/en',
    ios: 'https://apps.apple.com/app/id294855237',
    android: 'https://play.google.com/store/apps/details?id=ch.sbb.mobile.android.b2c',
    sources: [
      { title: 'SBB · Half Fare Travelcard', url: 'https://www.sbb.ch/en/offers/half-fare-travelcard' },
      { title: 'SBB · EasyRide', url: 'https://www.sbb.ch/en/travel-information/apps/sbb-mobile/easyride.html' },
    ],
    verifiedAt: '2026-11-21',
  },
  oebb: {
    id: 'oebb', name: 'ÖBB Tickets', operator: 'ÖBB', country: 'AT', scope: 'rail',
    covers: { zh: '奥地利火车及跨境车，也能买各地公交的城市票、周票和月票', en: 'Austrian and cross-border trains, plus city, weekly and monthly tickets for regional transit' },
    savings: [
      { zh: 'Sparschiene 特价票越早买越便宜，App 里可以直接订', en: 'Sparschiene fares are cheapest early and bookable in the app' },
      { zh: '下单后 3 分钟内可以一键撤销，Sparschiene 也可以', en: 'Any booking can be undone with one tap within 3 minutes — even Sparschiene' },
    ],
    payment: { verdict: 'app-needed', text: { zh: '火车不能刷卡上车，要提前在 App、官网或售票机买票', en: 'You cannot tap onto trains — buy in the app, online or at a machine first' } },
    account: {
      fields: { zh: 'ÖBB 账号，所需字段待核实', en: 'An ÖBB account; required fields unconfirmed' },
      guest: { zh: '能否不注册购票待核实', en: 'Whether you can buy without an account is unconfirmed' },
    },
    web: 'https://www.oebb.at/en/',
    ios: 'https://apps.apple.com/app/id1041401604',
    android: 'https://play.google.com/store/apps/details?id=at.oebb.ts',
    sources: [
      { title: 'ÖBB · The ÖBB app', url: 'https://www.oebb.at/en/tickets-kundenkarten/online-mobile-ticketing/oebb-app' },
    ],
    verifiedAt: '2026-11-21',
  },
  wienmobil: {
    id: 'wienmobil', name: 'WienMobil', operator: 'Wiener Linien', country: 'AT', scope: 'city',
    covers: { zh: '维也纳地铁、有轨电车、公交：单程票、24 小时票、7 天票', en: 'Vienna U-Bahn, tram and bus: single, 24-hour and 7-day tickets' },
    savings: [
      { zh: '48 和 72 小时票从 2026 年 1 月 1 日起停售，玩两三天改买 24 小时票或 7 天票', en: '48- and 72-hour tickets ended on 1 Jan 2026 — use 24-hour or 7-day tickets instead' },
    ],
    payment: { verdict: 'tap-partly', text: { zh: '正在试点 Tap+Ride：可以直接刷银行卡、手机或手表买单程票（试点阶段，不是所有地方都能用）', en: 'Tap+Ride is being piloted: buy a single ticket by tapping a bank card, phone or watch (a trial, not everywhere)' } },
    account: {
      fields: { zh: 'WienMobil 账号，所需字段待核实', en: 'A WienMobil account; required fields unconfirmed' },
      guest: { zh: '能否不注册购票待核实', en: 'Whether you can buy without an account is unconfirmed' },
      pitfall: { zh: 'App 买的电子票实名，乘车时要随身带护照等带照片的证件', en: 'App tickets are personal — carry photo ID such as your passport when you ride' },
    },
    web: 'https://www.wienerlinien.at/wienmobil',
    ios: 'https://apps.apple.com/app/id1107918142',
    android: 'https://play.google.com/store/apps/details?id=at.wienerlinien.wienmobillab',
    sources: [
      { title: 'Wiener Linien · 24 Stunden WIEN', url: 'https://www.wienerlinien.at/en/24-stunden-wien' },
      { title: 'Wiener Linien · Digitalisierung', url: 'https://www.wienerlinien.at/de/digitalisierung' },
    ],
    verifiedAt: '2026-11-21',
  },
  renfe: {
    id: 'renfe', name: 'Renfe', operator: 'Renfe Viajeros', country: 'ES', scope: 'rail',
    covers: { zh: '西班牙国铁：AVE 高铁、长途和地区火车', en: 'Spanish national rail: AVE high-speed, long-distance and regional trains' },
    savings: [
      { zh: '马德里–巴塞罗那等高铁线路还有 Iryo、Ouigo 竞争，西班牙竞争监管机构的数据显示竞争拉低了票价，下单前比较三家', en: 'High-speed routes such as Madrid–Barcelona also have Iryo and Ouigo; Spain’s competition regulator found competition lowered fares — compare all three' },
    ],
    payment: { verdict: 'app-needed', text: { zh: '火车要提前买票，不能上车刷卡', en: 'Buy before boarding — no tapping on trains' } },
    account: {
      fields: { zh: 'Renfe 账号，所需字段待核实', en: 'A Renfe account; required fields unconfirmed' },
      guest: { zh: '能否不注册购票待核实', en: 'Whether you can buy without an account is unconfirmed' },
    },
    web: 'https://www.renfe.com/',
    ios: 'https://apps.apple.com/app/id1544224672',
    android: 'https://play.google.com/store/apps/details?id=com.renfeviajeros.ticket',
    sources: [
      { title: 'CNMC · Annual rail report 2025', url: 'https://www.cnmc.es/prensa/inf-anual-ferro-25-20260717' },
    ],
    verifiedAt: '2026-11-21',
  },
  tmb: {
    id: 'tmb', name: 'TMB App', operator: 'TMB', country: 'ES', scope: 'city',
    covers: { zh: '巴塞罗那地铁和公交；多次票用 T-mobilitat 卡或安卓 NFC 手机', en: 'Barcelona metro and buses; multi-trip tickets on a T-mobilitat card or an Android NFC phone' },
    savings: [
      { zh: '坐好几趟就买 T-casual 多次票，比每次刷银行卡买单程票便宜很多', en: 'Riding several times: a T-casual multi-trip ticket is much cheaper than buying singles by bank card' },
    ],
    payment: { verdict: 'tap-partly', text: { zh: '部分地铁入口（例如 Sants 站）可以直接刷非接触银行卡、手机或手表，买的是单程票；不是所有入口都支持', en: 'Some metro entrances (e.g. Sants) accept a contactless bank card, phone or watch for a single ticket — not every entrance' } },
    account: {
      fields: { zh: '刷银行卡不需要账号，可以在 TMB 网站登记银行卡查行程和发票；T-mobilitat 账号所需字段待核实', en: 'Bank-card tapping needs no account (register the card on the TMB site for trips and receipts); T-mobilitat account fields unconfirmed' },
      guest: { zh: '刷银行卡买单程票不需要注册', en: 'Single tickets by bank card need no registration' },
      pitfall: { zh: '手机版 T-mobilitat 目前只支持安卓 NFC 手机，iPhone 用户要买实体卡', en: 'Mobile T-mobilitat only works on Android NFC phones — iPhone users need a physical card' },
    },
    web: 'https://www.tmb.cat/en/tmb-app',
    ios: 'https://apps.apple.com/app/id387847254',
    android: 'https://play.google.com/store/apps/details?id=com.geomobile.tmbmobile',
    sources: [
      { title: 'TMB · Validation with bank card', url: 'https://www.tmb.cat/en/barcelona-fares-metro-bus/bank-card-validation' },
      { title: 'TMB · T-mobilitat supports', url: 'https://www.tmb.cat/es/tarifas-metro-bus-barcelona/t-mobilitat/como-funciona/elige-soporte' },
    ],
    verifiedAt: '2026-11-21',
  },
}

const PLACE_PATTERNS: { country: TicketCountry; city?: TicketCity; pattern: RegExp }[] = [
  { country: 'AT', city: 'vienna', pattern: /vienna|\bwien\b|维也纳/i },
  { country: 'ES', city: 'barcelona', pattern: /barcelona|巴塞罗那/i },
  { country: 'FR', city: 'paris', pattern: /\bparis\b|巴黎|île-de-france|ile-de-france|法兰西岛|\bversailles\b|凡尔赛|\b(?:cdg|orly)\b|charles[- ]de[- ]gaulle/i },
  { country: 'DE', city: 'berlin', pattern: /\bberlin\b|柏林|\bpotsdam\b|波茨坦|\bber\b/i },
  { country: 'FR', pattern: /\bfrance\b|\bfrankreich\b|法国|\b(?:lyon|marseille|nice|strasbourg|bordeaux|lille|toulouse|nantes|montpellier|rennes|avignon|annecy|colmar|reims|dijon)\b|里昂|马赛|尼斯|斯特拉斯堡|波尔多|里尔|图卢兹|南特|蒙彼利埃|阿维尼翁|安纳西|科尔马/i },
  { country: 'CH', pattern: /switzerland|schweiz|suisse|瑞士|z(?:ü|u|ue)rich|苏黎世|st\.? ?gallen|圣加仑|\bbern\b|伯尔尼|\bbasel\b|巴塞尔|geneva|genève|geneve|日内瓦|lausanne|洛桑|lucerne|luzern|琉森|卢塞恩|interlaken|因特拉肯|zermatt|采尔马特|lugano|卢加诺|grindelwald|格林德瓦|\bchur\b|库尔/i },
  { country: 'AT', pattern: /austria|österreich|oesterreich|奥地利|salzburg|萨尔茨堡|innsbruck|因斯布鲁克|\bgraz\b|格拉茨|\blinz\b|林茨|hallstatt|哈尔施塔特/i },
  { country: 'ES', pattern: /\bspain\b|españa|espana|西班牙|madrid|马德里|sevill|塞维利亚|valencia|瓦伦西亚|málaga|malaga|马拉加|granada|格拉纳达|bilbao|毕尔巴鄂/i },
  { country: 'DE', pattern: /\bgermany\b|\bdeutschland\b|德国|\b(?:munich|münchen|muenchen|hamburg|frankfurt|cologne|köln|koeln|stuttgart|düsseldorf|dusseldorf|leipzig|dresden|nuremberg|nürnberg|heidelberg|bremen|hannover|bonn|freiburg)\b|慕尼黑|汉堡|法兰克福|科隆|斯图加特|杜塞尔多夫|莱比锡|德累斯顿|纽伦堡|海德堡|不来梅|汉诺威|弗莱堡/i },
]

export function placeRegion(place: string): { country: TicketCountry | null; city: TicketCity | null } {
  for (const row of PLACE_PATTERNS) if (row.pattern.test(place)) return { country: row.country, city: row.city ?? null }
  return { country: null, city: null }
}

const railApp: Record<TicketCountry, TicketAppId> = { FR: 'sncf-connect', DE: 'db-navigator', CH: 'sbb', AT: 'oebb', ES: 'renfe' }
const railReason: Record<TicketCountry, Bilingual> = {
  FR: { zh: '法国火车官方渠道，价格和优惠卡都在这里', en: 'The official channel for French trains, fares and discount cards' },
  DE: { zh: '德国铁路官方渠道，Sparpreis 早鸟价在这里', en: 'The official channel for German rail and its early-bird Sparpreis fares' },
  CH: { zh: '瑞士火车、公交、船一个 App 全包，Supersaver 特价票在这里', en: 'Swiss trains, buses and boats in one app, with Supersaver fares' },
  AT: { zh: '奥地利铁路官方渠道，Sparschiene 早鸟价在这里', en: 'The official channel for Austrian rail and its early-bird Sparschiene fares' },
  ES: { zh: '西班牙国铁官方渠道；高铁线路记得和 Iryo、Ouigo 比价', en: 'The official channel for Spanish rail — compare with Iryo and Ouigo on high-speed routes' },
}
const cityApp: Record<TicketCity, TicketAppId> = { paris: 'idfm', berlin: 'bvg', vienna: 'wienmobil', barcelona: 'tmb' }
const cityReason: Record<TicketCity, Bilingual> = {
  paris: { zh: '到巴黎后坐地铁、RER 和公交，用手机直接买票刷卡', en: 'Ride the Paris metro, RER and buses with tickets on your phone' },
  berlin: { zh: '到柏林后坐地铁、S-Bahn 和公交，在 App 里买票', en: 'Buy Berlin U-Bahn, S-Bahn and bus tickets in the app' },
  vienna: { zh: '到维也纳后坐地铁、有轨电车和公交，在 App 里买票', en: 'Buy Vienna U-Bahn, tram and bus tickets in the app' },
  barcelona: { zh: '到巴塞罗那后坐地铁和公交，查线路、买票', en: 'Plan and pay for Barcelona metro and bus rides' },
}

/** Rail apps for a journey between two places: the home operator, or both operators to compare on a cross-border trip. */
export function railAppsFor(from: string, to: string): TicketAppAdvice[] {
  const a = placeRegion(from).country, b = placeRegion(to).country
  const countries = [...new Set([a, b].filter((c): c is TicketCountry => !!c))]
  if (countries.length === 2) return countries.map(country => ({
    app: TICKET_APPS[railApp[country]], role: 'compare',
    reason: { zh: '跨境车两国铁路都卖，同一车次价格可能不同，下单前两边都查一下', en: 'Both countries’ railways sell this cross-border trip and fares can differ — check both before paying' },
  }))
  return countries.map(country => ({ app: TICKET_APPS[railApp[country]], role: 'buy', reason: railReason[country] }))
}

/** City transit app for places the traveller will stay in. */
export function cityAppsFor(places: string[]): TicketAppAdvice[] {
  const cities = [...new Set(places.map(place => placeRegion(place).city).filter((c): c is TicketCity => !!c))]
  return cities.map(city => ({ app: TICKET_APPS[cityApp[city]], role: 'city', reason: cityReason[city] }))
}

/** Apps for one ticket: rail apps for trains, plus the arrival city's transit app on the outbound leg. */
export function ticketAppsForTicket(ticket: { mode: string; direction: string; from: string; to: string }): TicketAppAdvice[] {
  const rail = ticket.mode === 'train' ? railAppsFor(ticket.from, ticket.to) : []
  const city = ticket.direction === 'outbound' ? cityAppsFor([ticket.to]) : []
  return [...rail, ...city]
}

/** Apps for a whole trip from its public departure and destination. */
export function ticketAppsForTrip(departure: string, destination: string, places: string[] = []): TicketAppAdvice[] {
  const rail = departure ? railAppsFor(departure, destination) : railAppsFor(destination, destination)
  return [...rail, ...cityAppsFor([destination, ...places])]
}

export interface TicketAppBrief {
  name: string; role: TicketAppAdvice['role']; reason: string; covers: string; savings: string[]
  payment: TicketApp['payment']['verdict']; tap: string
  signup: string; guest: string; pitfall: string; web: string; sources: string[]; verifiedAt: string
}
/** Compact, single-language form for agent tool results. */
export function ticketAppBriefs(advice: TicketAppAdvice[], lang: 'zh' | 'en' = 'zh'): TicketAppBrief[] {
  return advice.map(({ app, role, reason }) => ({
    name: app.name, role, reason: reason[lang], covers: app.covers[lang], savings: app.savings.map(s => s[lang]),
    payment: app.payment.verdict, tap: app.payment.text[lang],
    signup: app.account.fields[lang], guest: app.account.guest[lang], pitfall: app.account.pitfall?.[lang] ?? '',
    web: app.web, sources: app.sources.map(s => s.url), verifiedAt: app.verifiedAt,
  }))
}
