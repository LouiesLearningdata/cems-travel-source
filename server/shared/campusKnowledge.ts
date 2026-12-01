/**
 * Exchange-school knowledge base: what exchange students learn on site that public pages don't say
 * plainly. Every entry is either `official` (with a university URL) or `student` (reported by named
 * cohorts, with a count of independent reports). The agent must present student reports as such —
 * never as school rules — and must not tell anyone to skip class.
 *
 * Adding entries: copy one object below, fill every field, keep `claim` to one fact, and record the
 * term it applies to. See specs/campus-knowledge/README.md for the collection template.
 */
import type { Bilingual } from './ticketApps.js'

export type CampusTopic = 'scheduling' | 'attendance' | 'exams' | 'admin' | 'housing' | 'life'
export interface CampusSchool { id: string; name: Bilingual; match: RegExp }
export interface CampusEntry {
  id: string
  school: string
  topic: CampusTopic
  /** A specific course, or the whole school. */
  course?: { code?: string; name: string }
  /** The term the fact was observed in, e.g. 2026-autumn. */
  term: string
  claim: Bilingual
  /** How it changes travel planning. */
  travelImpact: Bilingual
  source: { kind: 'official'; title: string; url: string } | { kind: 'student'; cohort: string; reports: number }
  verifiedAt: string
}

export const CAMPUS_SCHOOLS: CampusSchool[] = [
  { id: 'unisg', name: { zh: '圣加仑大学（HSG）', en: 'University of St.Gallen (HSG)' }, match: /st\.? ?gallen|unisg|\bhsg\b|圣加仑/i },
]

export const CAMPUS_KNOWLEDGE: CampusEntry[] = [
  {
    id: 'unisg-block-courses', school: 'unisg', topic: 'scheduling', term: '2026-autumn',
    claim: { zh: '课程有两种排法：贯穿整个 13 周学期，或者集中几天上完的 block 课程。所以课表不是每周固定的。', en: 'Courses either run across the full 13-week semester or as block seminars over a few days, so the timetable is not the same every week.' },
    travelImpact: { zh: '先把每门课的具体上课日期导入课表，再找整周没课的空档旅行，不要按“每周固定几天有课”来估。', en: 'Import each course’s actual dates into your calendar and look for fully free weeks, rather than assuming fixed weekly class days.' },
    source: { kind: 'official', title: 'HSG Fact Sheet 2026/27', url: 'https://international.hit-u.ac.jp/hp-international/wp-content/uploads/2025/12/11301_HSG_FactSheet_26-27fin.pdf' },
    verifiedAt: '2026-11-21',
  },
  {
    id: 'unisg-break-block', school: 'unisg', topic: 'scheduling', term: '2026-autumn',
    claim: { zh: '每个学期中间有两周学期假，但 block 课程经常就排在这段不上普通课的时间里。', en: 'Each semester has a two-week break, but block courses are often scheduled in that lecture-free time.' },
    travelImpact: { zh: '学期假是最好的旅行窗口，订票前先确认自己的 block 课程有没有排在这两周。', en: 'The break is the best travel window — confirm none of your block courses falls in it before booking.' },
    source: { kind: 'official', title: 'HSG · Uni ABCs', url: 'https://www.unisg.ch/en/studying/orientation/uni-abcs/' },
    verifiedAt: '2026-11-21',
  },
  {
    id: 'unisg-attendance-varies', school: 'unisg', topic: 'attendance', term: '2026-autumn',
    claim: { zh: '不同课程的出勤要求差别很大：有的课不点名，有的课有出勤或课堂参与分，以每门课的课程说明为准。', en: 'Attendance rules differ a lot between courses: some take no roll call, others grade attendance or participation — the course fact sheet decides.' },
    travelImpact: { zh: '排旅行前逐门看课程说明；有出勤分或课堂参与分的课，上课日不要排出行。不点名不等于可以缺课。', en: 'Check each course fact sheet before planning; keep class days free for courses that grade attendance or participation. No roll call does not mean you may skip.' },
    source: { kind: 'student', cohort: 'CEMS 2026 秋季交换生', reports: 1 },
    verifiedAt: '2026-11-21',
  },
]

/** The school record matching a semester's school name, if any. */
export function campusSchoolFor(schoolName: string): CampusSchool | undefined {
  return schoolName.trim() ? CAMPUS_SCHOOLS.find(s => s.match.test(schoolName)) : undefined
}

export function campusKnowledgeFor(schoolName: string): CampusEntry[] {
  const school = campusSchoolFor(schoolName)
  return school ? CAMPUS_KNOWLEDGE.filter(e => e.school === school.id) : []
}

export interface CampusBrief { school: string; topic: CampusTopic; course: string; term: string; claim: string; travelImpact: string; source: string }
export function campusBriefs(entries: CampusEntry[], lang: 'zh' | 'en' = 'zh'): CampusBrief[] {
  return entries.map(e => {
    const school = CAMPUS_SCHOOLS.find(s => s.id === e.school)!
    return {
      school: school.name[lang], topic: e.topic, course: e.course ? [e.course.code, e.course.name].filter(Boolean).join(' ') : '', term: e.term,
      claim: e.claim[lang], travelImpact: e.travelImpact[lang],
      source: e.source.kind === 'official' ? `official: ${e.source.url}` : `student report (${e.source.cohort}, ${e.source.reports} report${e.source.reports === 1 ? '' : 's'})`,
    }
  })
}

export const CAMPUS_PROMPT = '\ncampus_knowledge 是交换院校知识库（按学校名匹配；只使用与用户 schoolName 对应的学校）。规划学期旅行时用 travelImpact 找出合适的旅行窗口和需要避开的日子；source 以 official 开头的可以作为学校信息陈述，student report 只能说“往届或同学反馈”，并提醒用户以课程说明为准。不能建议用户逃课或缺勤，不能把不点名说成可以不上课。'
