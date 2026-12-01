import { db } from '@/utils/cloudbase'
import { rpc } from '@/travel/service'
import { t } from '@/i18n'
import { parseSemester, type SemesterGroup, type SemesterRecord, type SemesterSummary, type SemesterProfile, type ShareScope, type SharedSemester } from '../../../server/shared/semester'

export async function listSemesters(): Promise<SemesterSummary[]> {
  const { data, error } = await db.from('cems_semester').select('id,version,status,data,updated_at').order('updated_at', { ascending: false })
  if (error) throw error
  return (data || []).map((row: { id: string; version: number; status: SemesterSummary['status']; data: Omit<SemesterProfile, 'wishes'>; updated_at: string }) => ({ id: row.id, version: row.version, status: row.status, title: row.data.title, city: row.data.city, startDate: row.data.startDate, endDate: row.data.endDate, updatedAt: row.updated_at }))
}
export async function getSemester(id: string): Promise<SemesterRecord> {
  const record = await rpc<SemesterRecord>('cems_semester_context', { p_id: id })
  parseSemester(record.data)
  return record
}
export async function saveSemester(id: string, version: number, data: SemesterProfile, submit: boolean, calendarVersion: number): Promise<SemesterRecord> {
  return rpc('cems_save_semester', { p_id: id, p_version: version, p_data: parseSemester(data, submit), p_submit: submit, p_calendar_version: calendarVersion })
}
export function semesterGroups(): Promise<SemesterGroup[]> { return rpc('cems_semester_groups') }
export function calendarVersion(): Promise<number> { return rpc('cems_semester_calendar_version') }
export function shareSemester(record: SemesterRecord, groupId: number, scopes: ShareScope[]): Promise<SemesterRecord> {
  return rpc('cems_set_semester_share', { p_id: record.id, p_version: record.version, p_group_id: groupId, p_scopes: scopes })
}
export function sharedSemesters(groupId: number): Promise<SharedSemester[]> { return rpc('cems_shared_semesters', { p_group_id: groupId }) }
export function semesterError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message || '')
  const errors: [string, string, string][] = [
    ['CALENDAR_CHANGED', '课表已经更新，请重新载入并核对可旅行时间。当前输入仍保留。', 'Your calendar changed. Reload and review your availability; your edits are preserved.'],
    ['VERSION_CONFLICT', '另一台设备已更新这份资料，请先重新载入，当前输入仍保留。', 'This brief changed on another device. Reload before saving; your edits are preserved.'],
    ['SEMESTER_INCOMPLETE', '请补充学校、城市、国家、交换日期、预算和至少一个愿望，再确认资料。', 'Add your school, city, country, semester dates, budget and at least one wish before confirming.'],
    ['INVALID_BUDGET', '请填写有效金额，最多两位小数；预留金不能超过总预算。', 'Enter valid amounts with up to two decimal places. Your reserve cannot exceed your budget.'],
    ['INVALID_WISH', '请核对愿望内容，Top 3 名次不能重复，不感兴趣的地点不能进入 Top 3。', 'Check your wishes. Top 3 ranks must be distinct; skipped places cannot be ranked.'],
    ['INVALID_PROTECTED_PERIOD', '请核对学习保护时间的名称与日期，日期须在交换期间内。', 'Check the protected period’s title and dates within your semester.'],
    ['INVALID_DATES', '请填写有效起止日期，结束不早于开始，范围不超过 371 天。', 'Use valid dates in order, spanning no more than 371 days.'],
    ['INVALID_TIME_ZONE', '请填写有效时区，例如 Europe/Zurich。', 'Enter a valid time zone, such as Europe/Zurich.'],
    ['INVALID_COUNTRY', '国家请填写两位大写代码，例如 CH、AT 或 ES。', 'Use a two-letter uppercase country code, such as CH, AT or ES.'],
    ['GROUP_ACCESS_DENIED', '你当前不在这个小组，不能读取或新增共享。', 'You no longer have access to this group.'],
    ['SEMESTER_NOT_FOUND', '找不到这份本人学期资料，或当前没有访问权限。', 'This personal semester brief is unavailable.'],
    ['LOGIN_REQUIRED', '请使用 Google 或已验证邮箱账号登录。', 'Sign in with Google or a verified email account.'],
    ['INVALID_', '部分资料格式不正确，请核对输入。', 'Some fields are invalid. Please review your input.'],
  ]
  for (const [code, zh, en] of errors) if (message.includes(code)) return t(zh, en)
  if (/PGRST202|schema cache|does not exist/.test(message)) return t('学期服务暂未就绪，请稍后重新载入。', 'The semester service is not ready. Please reload shortly.')
  return t('操作暂未完成，资料仍保留在页面中。保存结果不明时请先重新载入核对。', 'The operation did not complete. Your edits remain here. Reload to check if a save may have completed.')
}
