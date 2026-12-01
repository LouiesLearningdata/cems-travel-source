/** Choice answers remain readable in the existing shared constraints field. */
export const plannerQuestions = [
  { key:'预算', label:'这次更看重哪一种预算安排？', steps:[0], options:['节省优先','价格与体验平衡','舒适优先','还没决定'] },
  { key:'接驳', label:'景点之间怎么走？', steps:[1,4], options:['公共交通优先','交通不便时考虑一日团','可以自驾','还没决定'] },
  { key:'步行', label:'可以接受多少步行？', steps:[1], options:['少走路','适量步行','愿意徒步','还没决定'] },
  { key:'住宿', label:'希望住在哪里？', steps:[5], options:['公共交通方便','靠近主要景点','价格优先','已有住宿安排','当天往返无需住宿'] },
] as const
export type PlannerChoiceKey = typeof plannerQuestions[number]['key']
export function readPlannerChoice(text:string, key:PlannerChoiceKey):string {
  const question=plannerQuestions.find(item=>item.key===key)!
  return question.options.find(option=>text.includes(`[${key}=${option}]`)) || ''
}
export function writePlannerChoice(text:string, key:PlannerChoiceKey, value:string):string {
  const question=plannerQuestions.find(item=>item.key===key)!
  if (!question.options.some(option=>option===value)) throw new Error('请选择已有选项')
  let next=text
  for(const option of question.options) next=next.replaceAll(`[${key}=${option}]`,'')
  next=(next.trim()+` [${key}=${value}]`).trim()
  if(next.length>200) throw new Error('补充条件较长，请精简后再选择；原有内容已保留')
  return next
}
export function plannerFreeNotes(text:string):string {
  for(const question of plannerQuestions) for(const option of question.options) text=text.replaceAll(`[${question.key}=${option}]`,'')
  return text.trim()
}
export function replacePlannerFreeNotes(text:string, notes:string):string {
  const markers=plannerQuestions.flatMap(question=>question.options.filter(option=>text.includes(`[${question.key}=${option}]`)).map(option=>`[${question.key}=${option}]`))
  const next=[notes.trim(),...markers].filter(Boolean).join(' ')
  if(next.length>200) throw new Error('补充条件过长，请精简后再保存；已选条件会继续保留')
  return next
}
export const plannerChoiceGuide = {
  note:'用户明确回答的规划条件可通过 update_plan 写回当前草稿；一次只问一个尚未确认的条件。不得把推荐或猜测当作用户选择。constraints 最长200字，保留已有文字，只替换用户明确更改的对应标记。餐饮只提示区域和特色，不推荐具体餐厅或安排用餐时间。正式行程仍需用户确认。',
  choices:plannerQuestions.map(({key,options})=>({field:'constraints',format:`[${key}=选项]`,options})),
}
