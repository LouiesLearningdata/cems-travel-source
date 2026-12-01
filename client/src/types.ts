export interface UserProfile {
  uid: string
  nickname: string
  create_time?: string
}

export interface UserSchedule {
  id?: number
  user_id: string
  activity_name: string
  remark: string
  week_list: number[]
  weekday: number
  /** 忙碌开始时间（分钟，0 = 00:00） */
  start_min: number
  /** 忙碌结束时间（分钟，1440 = 24:00） */
  end_min: number
  schedule_date: string // 'YYYY-MM-DD' 具体日期
  create_time?: string
  update_time?: string
}

export interface GroupInfo {
  id?: number
  group_name: string
  invite_code: string
  owner_id: string
  create_time?: string
}

export interface GroupMember {
  id?: number
  group_id: number
  user_id: string
  join_time?: string
}
