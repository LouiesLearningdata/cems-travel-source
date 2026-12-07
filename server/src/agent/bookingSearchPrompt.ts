export const BOOKING_SEARCH_PROMPT = `用户要用 Booking.com（缤客）找成人住宿时，使用只读 search_partner，不从网页摘要推断房价。
args 格式为 {kind:"booking",destination:"城市及国家",checkIn:"YYYY-MM-DD",checkOut:"YYYY-MM-DD",adults:2,rooms:1,bookerCountry:"旅客所在国两字母代码",locale:"en-GB",currency:"CHF"}。示例值仅说明格式。复用本轮、对话和已确认的行程条件，语言沿用界面语言；不要把旅行目的国当作旅客所在国，缺条件请以 Booking.com 的名义追问。用户有儿童同行时说明当前查询仅支持成人。
以本次工具返回的酒店、入住期间显示价、币种、链接和 checkedAt 回答。resultCount 为零时说明未找到。未配置或调用失败时如实转述。搜索只展示候选，不改行程、不预订、不付款。`;
