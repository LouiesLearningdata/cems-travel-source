import { localDate, shiftDate } from '../../shared/travel.js'
import { zonedInstant } from '../../shared/coordinationPlanning.js'
import type { IdeaAvailability, IdeaWindow } from '../../shared/exchangeIdeas.js'
import type { OnboardingRecord } from '../../shared/onboarding.js'
import type { openDatabase } from '../database.js'
import type { SemesterRecord } from '../../shared/semester.js'

type Database = Awaited<ReturnType<typeof openDatabase>>
export interface BusyDay {
  date: string
  start: number
  end: number
}

function monthEnd(month: string) {
  const [year, value] = month.split('-').map(Number)
  return new Date(Date.UTC(year, value, 0)).toISOString().slice(0, 10)
}

/** A returned window has no overlap with the reviewed calendar or a protected period. */
export function findIdeaWindows(record: OnboardingRecord, busy: BusyDay[], calendarTimeZone: string,
  protectedDates: IdeaWindow[], today: string, days: number): IdeaAvailability {
  const { profile, confirmedSteps } = record
  const noClasses = profile.calendarStatus === 'no_courses'
  if (!confirmedSteps.includes(1) || !profile.timeZone || (!noClasses &&
    (!profile.calendarReviewed || profile.calendarStatus !== 'available'))) {
    return { status: 'review_needed', windows: [] }
  }
  const start = profile.startDate || (profile.startMonth ? `${profile.startMonth}-01` : '')
  const end = profile.endDate || (profile.endMonth ? monthEnd(profile.endMonth) : '')
  if (!start || !end) return { status: 'dates_needed', windows: [] }

  const busyDates = new Set<string>()
  for (const block of busy) {
    const point = (minute: number) => {
      const date = minute === 1440 ? shiftDate(block.date, 1) : block.date
      const clock = `${String(Math.floor(minute % 1440 / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
      return Date.parse(zonedInstant(date, clock, calendarTimeZone))
    }
    try {
      const first = localDate(new Date(point(block.start)), profile.timeZone)
      const last = localDate(new Date(point(block.end) - 1), profile.timeZone)
      busyDates.add(first)
      busyDates.add(last)
    } catch {
      // A malformed calendar time cannot be used as evidence that this date is free.
      for (const delta of [-1, 0, 1]) busyDates.add(shiftDate(block.date, delta))
    }
  }
  const recorded = [...busyDates].filter(date => date >= start && date <= end).sort()
  if (!noClasses && !recorded.length) return { status: 'outside_coverage', windows: [] }
  // A calendar imported for a different semester does not imply availability here.
  const first = [start, shiftDate(today, 1), ...(noClasses ? [] : [recorded[0]])].sort().at(-1)!
  const last = [end, shiftDate(first, 365), ...(noClasses ? [] : [recorded.at(-1)!])].sort()[0]
  if (first > last) return { status: 'outside_coverage', windows: [] }

  const blocked = (date: string) => busyDates.has(date) || protectedDates.some(p => p.from <= date && date <= p.to)
  const windows: IdeaWindow[] = []
  for (let from = first; shiftDate(from, days - 1) <= last; from = shiftDate(from, 1)) {
    const to = shiftDate(from, days - 1)
    if (Array.from({ length: days }, (_, j) => shiftDate(from, j)).some(blocked)) continue
    windows.push({ from, to })
    from = to
  }
  const isWeekend = (date: string) => [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay())
  // Include enough dates to cover a long exchange semester and seasonal flights.
  windows.sort((a, b) => a.from.localeCompare(b.from))
  if (days === 1) windows.sort((a, b) => Number(isWeekend(b.from)) - Number(isWeekend(a.from)))
  return { status: 'reviewed', windows }
}

export async function readIdeaAvailability(database: Database, record: OnboardingRecord, today: string, days: number, semester?: SemesterRecord|null) {
  // The query excludes course names, class links and personal notes.
  const calendar = await database.withUser(async tx => {
    const timeZone = (await tx.query<{ timezone: string }>('SELECT timezone FROM profiles WHERE uid=auth.uid()')).rows[0]?.timezone
    const busy = (await tx.query<BusyDay>(`SELECT schedule_date::text AS date, start_min AS start, end_min AS end
      FROM user_schedule WHERE user_id=auth.uid() AND schedule_date IS NOT NULL
      ORDER BY schedule_date LIMIT 3001`)).rows
    return { timeZone, busy }
  })
  if (calendar.busy.length > 3000) return { status: 'review_needed', windows: [] } satisfies IdeaAvailability
  const saved = semester ?? (record.semesterId ? await database.rpc('cems_semester_context', { p_id: record.semesterId }) as SemesterRecord | null : null)
  const protectedDates = saved?.data.protectedPeriods
    .map(period => ({ from: period.startDate, to: period.endDate })) ?? []
  return findIdeaWindows(record, calendar.busy, calendar.timeZone || record.profile.timeZone, protectedDates, today, days)
}
