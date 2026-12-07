const cloudbase = require('@cloudbase/node-sdk')

// 云函数内 cloudbase.init({}) 走 SYMBOL_CURRENT_ENV，部分调用场景下取不到 envId，
// 会导致 rdb() 的 database 为 undefined（报 Accept-Profile header 错误），这里显式兜底。
const ENV_ID =
  process.env.TCB_ENV_ID ||
  process.env.CLOUDBASE_ENV_ID ||
  process.env.SCF_ENV_ID ||
  'testing-traveling-d0d6rjcec95778'

const DAY_MINUTES = 1440

let _db = null
function getDb() {
  if (!_db) {
    const app = cloudbase.init({ env: ENV_ID })
    // rdb 的 database 参数实际是 PostgREST 的 schema，必须传 'public'（不是 envId）
    _db = app.rdb({ instance: 'default', database: 'public' })
  }
  return _db
}

exports.main = async (event) => {
  const db = getDb()
  const groupId = Number(event && event.groupId)
  if (!groupId) {
    return { error: 'groupId is required' }
  }

  const members = await db.from('group_member').select('*').eq('group_id', groupId)
  if (members.error) {
    return { groupId, error: members.error.message || members.error }
  }
  const userIds = (members.data || []).map((m) => m.user_id)
  if (!userIds.length) {
    return { groupId, memberCount: 0, busyRanges: [], freeRanges: [{ start: 0, end: DAY_MINUTES }] }
  }

  const busy = await db
    .from('schedule_busy')
    .select('user_id, schedule_date, start_min, end_min')
    .in('user_id', userIds)
  if (busy.error) {
    return { groupId, error: busy.error.message || busy.error }
  }

  // 忙碌区间合并后取补集 = 全员共同空闲（分钟级，0 = 00:00，1440 = 24:00）
  const ranges = (busy.data || [])
    .map((r) => ({
      start: Number.isFinite(Number(r.start_min)) ? Number(r.start_min) : 0,
      end: Number.isFinite(Number(r.end_min)) ? Number(r.end_min) : DAY_MINUTES,
    }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)

  const busyRanges = []
  for (const r of ranges) {
    const last = busyRanges[busyRanges.length - 1]
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
    else busyRanges.push({ start: r.start, end: r.end })
  }

  const freeRanges = []
  let cursor = 0
  for (const r of busyRanges) {
    if (r.start > cursor) freeRanges.push({ start: cursor, end: r.start })
    cursor = Math.max(cursor, r.end)
  }
  if (cursor < DAY_MINUTES) freeRanges.push({ start: cursor, end: DAY_MINUTES })

  return { groupId, memberCount: userIds.length, busyRanges, freeRanges }
}
