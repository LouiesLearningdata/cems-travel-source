/**
 * Emergency knowledge base: what to do right now, what the rules give you, and how the agent helps,
 * for flight delays, cancellations, overbooking, rail disruption and cancelled tours in Europe.
 * Rights are restated from EU law and the EU's Your Europe pages. This is guidance, not legal advice:
 * the agent must not promise that compensation will be paid.
 */
import type { Bilingual } from './ticketApps.js'

export type EmergencyId = 'flight-delay' | 'flight-cancelled' | 'denied-boarding' | 'rail-disruption' | 'tour-cancelled'
export interface EmergencyPlaybook {
  id: EmergencyId
  title: Bilingual
  detect: RegExp
  /** Do these now, in order. */
  now: Bilingual[]
  /** What the rules give the traveller. */
  rights: Bilingual[]
  /** What the CEMS agent can do in this app. */
  agentCan: Bilingual[]
  scope: Bilingual
  sources: { title: string; url: string }[]
  verifiedAt: string
}

const AIR_SCOPE: Bilingual = {
  zh: '适用欧盟 261/2004 号条例：从欧盟、冰岛、挪威或瑞士机场出发的航班（任何航司），或由这些地区的航司飞往这些地区的航班。',
  en: 'EU Regulation 261/2004 applies to flights departing an EU, Iceland, Norway or Switzerland airport (any airline), or arriving there on an airline from those countries.',
}
const COMPENSATION: Bilingual = {
  zh: '补偿金额按航程距离：1500 公里以内 250 €；欧盟内超过 1500 公里或 1500–3500 公里 400 €；3500 公里以上 600 €。恶劣天气、空管限制、安全风险等“特殊情况”可以免除补偿，但照顾义务仍然存在。',
  en: 'Compensation by distance: €250 up to 1,500 km; €400 for intra-EU flights over 1,500 km or 1,500–3,500 km; €600 over 3,500 km. “Extraordinary circumstances” such as severe weather, air-traffic restrictions or security risks remove compensation, but not the duty of care.',
}
const AIR_SOURCES = [
  { title: 'Your Europe · Air passenger rights', url: 'https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_en.htm' },
  { title: 'EUR-Lex · Regulation (EC) 261/2004', url: 'https://eur-lex.europa.eu/eli/reg/2004/261/oj' },
]

export const EMERGENCY_PLAYBOOKS: EmergencyPlaybook[] = [
  {
    id: 'flight-delay', title: { zh: '航班延误', en: 'Flight delayed' },
    detect: /航班.{0,8}(?:延误|晚点|推迟|delay)|(?:延误|晚点).{0,6}航班|飞机.{0,6}(?:延误|晚点)|flight.{0,20}(?:delay|late)|delayed flight/i,
    now: [
      { zh: '截图或拍下航班状态和登机口公告，保留登机牌。', en: 'Screenshot the flight status and gate notices; keep your boarding pass.' },
      { zh: '向航司柜台索要餐饮券；需要过夜时要求安排酒店和接送。', en: 'Ask the airline desk for meal vouchers; if it runs overnight, ask for a hotel and transfer.' },
      { zh: '告诉 Agent 新的起飞时间，看后面的行程和住宿要不要调整。', en: 'Tell the agent the new departure time so it can check your onward plans and stay.' },
    ],
    rights: [
      { zh: '延误达到 2 小时（1500 公里以内）、3 小时（中程）或 4 小时（远程）起，航司要提供餐饮和通讯；需要过夜时提供酒店和接送。', en: 'From 2 h (up to 1,500 km), 3 h (medium) or 4 h (long haul) the airline must give meals and communication, plus a hotel and transfer if you are stuck overnight.' },
      { zh: '延误 5 小时以上，可以放弃这趟行程并申请退票。', en: 'At 5 h or more you may give up the trip and get a refund.' },
      { zh: '比原计划晚 3 小时以上到达目的地，可以申请补偿（金额见下）。', en: 'Arriving 3 h or more late can entitle you to compensation (see below).' },
      COMPENSATION,
    ],
    agentCan: [
      { zh: '根据新的到达时间，生成待你确认的行程调整', en: 'Draft itinerary changes for your new arrival time, for you to confirm' },
      { zh: '查替代航班或火车（来源和价格需要你核对）', en: 'Look up alternative flights or trains (you check sources and fares)' },
      { zh: '起草给航司的补偿申请邮件，由你本人发送', en: 'Draft a compensation claim email for you to send yourself' },
    ],
    scope: AIR_SCOPE, sources: AIR_SOURCES, verifiedAt: '2026-11-21',
  },
  {
    id: 'flight-cancelled', title: { zh: '航班取消', en: 'Flight cancelled' },
    detect: /航班.{0,8}(?:取消|被取消|停飞|cancel)|取消.{0,4}航班|停飞|flight.{0,20}cancel|cancell?ed.{0,10}flight/i,
    now: [
      { zh: '不要直接离开，先在航司 App 或柜台确认：改签哪一班，还是退票。', en: 'Before leaving, confirm in the airline app or at the desk whether you take a new flight or a refund.' },
      { zh: '保存取消通知和收到通知的时间（距起飞是否不足 14 天）。', en: 'Save the cancellation notice and when you received it (less than 14 days before departure matters).' },
      { zh: '等候期间按延误的标准索要餐饮，需要过夜时要求安排酒店。', en: 'While waiting, ask for meals and, if needed, a hotel, as for a delay.' },
    ],
    rights: [
      { zh: '你可以二选一：全额退票，或尽早改签到目的地（也可以改到你方便的日期）。', en: 'You choose: a full refund, or rerouting to your destination at the earliest opportunity (or a later date that suits you).' },
      { zh: '起飞前不足 14 天才通知取消的，可以申请补偿，除非航司提供了时间接近的替代航班，或属于特殊情况。', en: 'If told less than 14 days before departure you can claim compensation, unless the airline offered a close alternative flight or the cause was extraordinary.' },
      COMPENSATION,
    ],
    agentCan: [
      { zh: '比较改签航班和火车等替代方案，算上对后面行程的影响', en: 'Compare rebooking with alternatives such as trains, including the effect on your plans' },
      { zh: '生成待你确认的行程调整，标出受影响的住宿和门票', en: 'Draft itinerary changes for you to confirm, flagging affected stays and tickets' },
      { zh: '起草退票或补偿申请，由你本人提交', en: 'Draft the refund or compensation request for you to submit' },
    ],
    scope: AIR_SCOPE, sources: AIR_SOURCES, verifiedAt: '2026-11-21',
  },
  {
    id: 'denied-boarding', title: { zh: '超售被拒登机', en: 'Denied boarding (overbooking)' },
    detect: /超售|超卖|拒(?:绝)?登机|不让登机|上不了飞机|overbook|denied boarding|bumped/i,
    now: [
      { zh: '航司会先征求自愿放弃座位的人。是否自愿由你决定，答应前先问清能拿到什么。', en: 'The airline must first ask for volunteers — your choice; ask exactly what you get before agreeing.' },
      { zh: '如果是被迫拒登，要求航司出具书面说明。', en: 'If you are refused against your will, ask for a written statement.' },
      { zh: '补偿可以要求现金或银行转账；代金券只有你书面同意才能代替现金。', en: 'You can ask for compensation in cash or by bank transfer; vouchers replace cash only with your signed agreement.' },
    ],
    rights: [
      { zh: '被迫拒登时：当场获得补偿（金额见下），并可以选择退票或改签，等候期间享有餐饮和住宿照顾。', en: 'If denied boarding against your will: compensation on the spot (see below), plus refund or rerouting and care while you wait.' },
      COMPENSATION,
    ],
    agentCan: [
      { zh: '帮你判断改签后的到达时间对后面行程的影响', en: 'Work out how the rebooked arrival affects your plans' },
      { zh: '起草补偿申请，由你本人发送', en: 'Draft a compensation claim for you to send' },
    ],
    scope: AIR_SCOPE, sources: AIR_SOURCES, verifiedAt: '2026-11-21',
  },
  {
    id: 'rail-disruption', title: { zh: '火车延误或取消', en: 'Train delayed or cancelled' },
    detect: /(?:火车|列车|高铁|车次|\bice\b|\btgv\b|\bsbb\b|\bdb\b|\bsncf\b|ÖBB|obb).{0,12}(?:延误|晚点|取消|停运|delay|cancel)|(?:延误|晚点|取消).{0,6}(?:火车|列车)|train.{0,20}(?:delay|late|cancel)|missed (?:my )?connection|赶不上.{0,4}(?:转车|换乘)/i,
    now: [
      { zh: '保留车票，截图运营方 App 里的延误信息。', en: 'Keep your ticket and screenshot the delay in the operator’s app.' },
      { zh: '预计延误 60 分钟以上时，可以直接改乘后面的车次或改走其他线路，先问站务人员或看 App。', en: 'If a delay of 60+ minutes is expected you may take a later or different train — check with staff or the app.' },
      { zh: '到站后在运营方 App 或官网的乘客权利表格里申请补偿。', en: 'After arrival, claim through the operator’s passenger-rights form in its app or website.' },
    ],
    rights: [
      { zh: '欧盟铁路乘客条例（2021/782）：预计延误 60 分钟以上，可以选择退票、尽早改走其他线路，或改到以后的日期。', en: 'EU Rail Passenger Regulation 2021/782: with an expected delay of 60+ minutes you choose a refund, rerouting at the earliest opportunity, or a later date.' },
      { zh: '实际到达晚 60–119 分钟，补偿票价的 25%；晚 120 分钟以上，补偿 50%。等候时间长时提供餐饮，需要过夜时提供住宿。', en: 'Arriving 60–119 minutes late gives 25% of the fare back; 120+ minutes gives 50%. Meals during long waits and accommodation if you are stranded overnight.' },
      { zh: '瑞士不在欧盟，SBB 按瑞士规定执行，具体比例向 SBB 核实。', en: 'Switzerland is outside the EU; SBB follows Swiss rules — check the exact terms with SBB.' },
    ],
    agentCan: [
      { zh: '查下一班可以搭的车，重新估算到达时间', en: 'Find the next usable train and re-estimate your arrival' },
      { zh: '生成待你确认的行程调整', en: 'Draft itinerary changes for you to confirm' },
    ],
    scope: { zh: '适用于欧盟成员国的铁路；跨境车按出票运营方的规定执行。', en: 'Applies to rail in EU member states; cross-border tickets follow the issuing operator’s terms.' },
    sources: [
      { title: 'Your Europe · Rail passenger rights', url: 'https://europa.eu/youreurope/citizens/travel/passenger-rights/rail/index_en.htm' },
      { title: 'EUR-Lex · Regulation (EU) 2021/782', url: 'https://eur-lex.europa.eu/eli/reg/2021/782/oj' },
    ],
    verifiedAt: '2026-11-21',
  },
  {
    id: 'tour-cancelled', title: { zh: '旅行团 / 一日游临时取消', en: 'Tour or day trip cancelled' },
    detect: /(?:旅行团|跟团|一日游|团游|导游|tour|excursion|day trip).{0,12}(?:取消|不发团|成团失败|cancel)|(?:取消|不发团).{0,6}(?:旅行团|一日游|团)/i,
    now: [
      { zh: '保存取消通知、订单号和付款记录。', en: 'Save the cancellation notice, booking number and payment record.' },
      { zh: '先确认你买的是“打包旅游”（交通加住宿一起买），还是单独的一日游，两者的规定不同。', en: 'Check whether you bought a package (transport plus accommodation together) or a standalone day tour — the rules differ.' },
      { zh: '向平台或旅行社要求全额退款，或免费改期。', en: 'Ask the platform or operator for a full refund or a free date change.' },
    ],
    rights: [
      { zh: '打包旅游（欧盟 2015/2302 号指令）：组织方取消行程，必须在 14 天内全额退款；除非是人数不足并按时通知，或属于不可避免的特殊情况，否则还可能需要补偿。', en: 'Package travel (Directive 2015/2302): if the organiser cancels, you get a full refund within 14 days, and possibly compensation unless too few people booked and you were told in time, or the cause was unavoidable.' },
      { zh: '单独购买的一日游，按订购平台或运营方的条款处理，通常是退款或改期。', en: 'A standalone day tour follows the booking platform’s or operator’s terms, usually a refund or new date.' },
    ],
    agentCan: [
      { zh: '用一日游研究找替代团，或改成自由行路线', en: 'Find a replacement tour with day-tour research, or switch to independent travel' },
      { zh: '生成待你确认的当天行程调整', en: 'Draft a changed plan for that day for you to confirm' },
    ],
    scope: { zh: '打包旅游适用欧盟指令；单独购买的一日游按订购条款。', en: 'Packages follow the EU directive; standalone tours follow the booking terms.' },
    sources: [
      { title: 'Your Europe · Package travel', url: 'https://europa.eu/youreurope/citizens/travel/holidays/package-travel/index_en.htm' },
      { title: 'EUR-Lex · Directive (EU) 2015/2302', url: 'https://eur-lex.europa.eu/eli/dir/2015/2302/oj' },
    ],
    verifiedAt: '2026-11-21',
  },
]

/** Emergencies named in a traveller's message, most specific first (overbooking before delay). */
export function detectEmergencies(message: string): EmergencyPlaybook[] {
  const order: EmergencyId[] = ['denied-boarding', 'flight-cancelled', 'flight-delay', 'rail-disruption', 'tour-cancelled']
  const text = message.slice(0, 4000)
  return order.map(id => EMERGENCY_PLAYBOOKS.find(p => p.id === id)!).filter(p => p.detect.test(text))
}

export interface EmergencyBrief { id: EmergencyId; title: string; now: string[]; rights: string[]; agentCan: string[]; scope: string; sources: string[] }
export function emergencyBriefs(playbooks: EmergencyPlaybook[], lang: 'zh' | 'en' = 'zh'): EmergencyBrief[] {
  return playbooks.map(p => ({
    id: p.id, title: p.title[lang], now: p.now.map(x => x[lang]), rights: p.rights.map(x => x[lang]),
    agentCan: p.agentCan.map(x => x[lang]), scope: p.scope[lang], sources: p.sources.map(s => s.url),
  }))
}

export const EMERGENCY_PROMPT = `
当输入里有 emergency_playbook（应急知识库命中的场景）时：先用一句话安抚并确认情况，然后按剧本回答：
1. 先列 now 里的立即行动（最多 3 条）；2. 用 rights 说明用户的权利，金额和时限只能照抄剧本，不能自己计算距离或断言一定能拿到补偿，可以说“可能符合条件”；
3. 说明 agentCan 里你能马上做的事，并主动做第一步：需要替代交通就调用 search_travel_info，需要改行程就按规则返回待确认的 changes；
4. 用户要求时起草投诉或索赔邮件，写在 reply 里由用户本人发送，不能声称已经替用户提交；5. 提醒这不是法律意见，最终以航司、运营方或平台答复为准。`
