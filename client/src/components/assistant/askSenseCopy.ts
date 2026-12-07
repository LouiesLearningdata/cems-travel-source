/** Ask Sense sheet copy (Figma section 10 · A1–A4): what Sense is looking at and the suggestions for each tab. No budget prompts. */
type Pair = readonly [string, string]
export interface SenseSuggestion { icon: 'heart' | 'sun' | 'calendar' | 'users' | 'map' | 'train' | 'compass'; text: Pair; readOnly?: boolean }
export type SenseScope = 'trips' | 'calendar' | 'explore' | 'groups' | 'group' | 'semester' | 'trip' | 'other'

export function senseScope(path: string): SenseScope {
  if (path === '/home') return 'trips'
  if (path === '/schedule') return 'calendar'
  if (path === '/world-map' || path.startsWith('/destinations/')) return 'explore'
  if (path === '/coordination') return 'groups'
  if (/^\/group\/\d+$/.test(path)) return 'group'
  if (path === '/semester') return 'semester'
  if (path.startsWith('/travel/') || /\/trip\/\d+/.test(path)) return 'trip'
  return 'other'
}

export const scopeLabels: Record<SenseScope, Pair> = {
  trips: ['我的旅行', 'My trips'],
  calendar: ['日历', 'Calendar'],
  explore: ['探索', 'Explore'],
  groups: ['小组', 'Groups'],
  group: ['这个小组', 'This group'],
  semester: ['我的交换学期', 'My exchange semester'],
  trip: ['这趟旅行', 'This trip'],
  other: ['我的旅行', 'My trips'],
}

const general: SenseSuggestion[] = [
  { icon: 'heart', text: ['推荐我的下一趟旅行', 'Recommend my next trip'], readOnly: true },
  { icon: 'sun', text: ['我的心愿城市适合哪些月份？', 'Which months suit my wish cities?'], readOnly: true },
  { icon: 'calendar', text: ['把一趟旅行排成每日行程', 'Turn a trip into a daily schedule'] },
]

export const scopeSuggestions: Record<SenseScope, SenseSuggestion[]> = {
  trips: general,
  other: general,
  semester: general,
  calendar: [
    { icon: 'calendar', text: ['这个月哪个周末有空？', 'Which weekend is free this month?'], readOnly: true },
    { icon: 'heart', text: ['避开考试，推荐一趟周末旅行', 'Suggest a weekend away that avoids my exams'], readOnly: true },
    { icon: 'train', text: ['下一个空闲周末坐火车能去哪？', 'Where can I go by train on my next free weekend?'], readOnly: true },
  ],
  explore: [
    { icon: 'map', text: ['这里有什么值得去？', 'What is worth seeing here?'], readOnly: true },
    { icon: 'sun', text: ['什么时候去最合适？', 'When is the best time to go?'], readOnly: true },
    { icon: 'calendar', text: ['帮我在这里安排一个周末', 'Plan a weekend here'] },
  ],
  groups: [
    { icon: 'users', text: ['哪几天大家都有空？', 'Which dates suit the whole group?'], readOnly: true },
    { icon: 'heart', text: ['根据大家的心愿城市推荐一趟旅行', 'Suggest a trip from our wish cities'], readOnly: true },
    { icon: 'train', text: ['每个人怎么去最方便？', 'How would everyone get there?'], readOnly: true },
  ],
  group: [
    { icon: 'users', text: ['哪几天大家都有空？', 'Which dates suit the whole group?'], readOnly: true },
    { icon: 'heart', text: ['根据大家的心愿城市推荐一趟旅行', 'Suggest a trip from our wish cities'], readOnly: true },
    { icon: 'train', text: ['每个人怎么去最方便？', 'How would everyone get there?'], readOnly: true },
  ],
  trip: [
    { icon: 'calendar', text: ['帮我结合现有条件设计每日安排', 'Draft the day-by-day plan'] },
    { icon: 'sun', text: ['看看天气，需要调整吗？', 'Check the weather. Should we change anything?'], readOnly: true },
    { icon: 'compass', text: ['我想把节奏改得轻松一点', 'Make the pace more relaxed'] },
  ],
}

/** Sources the live assistant can actually use. Booking.com and Trainline stay off this list until the partner keys are set on the server (see MCP.md). */
export const senseSources: readonly Pair[] = [
  ['CEMS 知识库', 'CEMS knowledge base'],
  ['同学路线', 'Classmate routes'],
  ['天气', 'Weather'],
  ['你的日历', 'Your calendar'],
]
