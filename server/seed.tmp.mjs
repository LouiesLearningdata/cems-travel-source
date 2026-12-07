import {PGlite} from '@electric-sql/pglite'
const db=new PGlite(process.argv[2]+'/postgres')
const nick={'local-preview-user':'Maya','demo-2093742583808266240':'Leo','demo-2093773423955161088':'Aiko','demo-2092137495239073792':'Nora','demo-2092169504434946048':'Jonas','demo-2093713241560592384':'Sam','demo-2092140299676557312':'Elena'}
for(const [u,n] of Object.entries(nick))await db.query('update profiles set nickname=$2 where uid=$1',[u,n])
await db.query("update auth.users set name='Maya'")
for(const [id,n] of [[4,'Europe Explorers'],[5,'Alps Weekend Crew'],[6,'Weekend with Leo'],[7,'HSG Travel Circle']])await db.query('update group_info set group_name=$2 where id=$1',[id,n])
await db.query("update travel_proposal set destination='Lucerne', note='' where id=34")
await db.query("update travel_proposal set destination='Vienna' where id=1")
const titles={'卢塞恩周末':'Lucerne weekend','维也纳旅行':'Vienna trip','特内里费':'Tenerife','冰岛（11.10–11.12 独自旅行）':'Iceland','挪威 · 挪威缩影（Xing & Haowen）':'Norway in a Nutshell','意大利 · 多洛米蒂':'Dolomites, Italy','瑞士深度旅行':'Swiss Alps','西班牙 · 巴塞罗那':'Barcelona'}
for(const [a,b] of Object.entries(titles))await db.query("update cems_trip set data=jsonb_set(data,'{title}',to_jsonb($2::text)) where data->>'title'=$1",[a,b])
await db.query("update cems_trip set data=jsonb_set(data,'{notes}','\"\"'::jsonb)")
await db.query("delete from travel_itinerary where proposal_id=34")
const items=[
 ['2026-12-05','transport','Meet at Zürich Airport, train to Lucerne',0,{lat:47.4582,lon:8.5555,visit_duration:'1 hour'}],
 ['2026-12-05','attraction','Chapel Bridge',1,{lat:47.0517,lon:8.3074,visit_duration:'1 hour'}],
 ['2026-12-05','attraction','Lion Monument',2,{lat:47.0584,lon:8.3105,visit_duration:'30 min'}],
 ['2026-12-05','food','Fondue at Old Town',3,{lat:47.0518,lon:8.3062,visit_duration:'2 hours'}],
 ['2026-12-06','attraction','Mount Rigi',0,{lat:47.0563,lon:8.4852,visit_duration:'4 hours'}],
 ['2026-12-06','attraction','Lake Lucerne boat to Vitznau',1,{lat:47.0099,lon:8.4836,visit_duration:'1 hour'}],
 ['2026-12-06','food','Christmas market at Franziskanerplatz',2,{lat:47.0503,lon:8.3036,visit_duration:'2 hours'}],
 ['2026-12-07','attraction','Lucerne Old Town walk',0,{lat:47.0518,lon:8.3062,visit_duration:'2 hours'}],
 ['2026-12-07','attraction','Swiss Museum of Transport',1,{lat:47.0527,lon:8.3358,visit_duration:'3 hours'}],
 ['2026-12-07','transport','Trains home',2,{lat:47.0502,lon:8.3102,visit_duration:'1 hour'}]]
for(const [d,c,t,o,det] of items)await db.query("insert into travel_itinerary(proposal_id,itinerary_date,category,content,sort_order,detail,source) values(34,$1,$2,$3,$4,$5,'manual')",[d,c,t,o,JSON.stringify(det)])
await db.query(`update proposal_meeting set point=jsonb_set(point,'{reason}',to_jsonb('Leo flies from Vienna (1 h 20 min), Maya flies from Barcelona (1 h 45 min), Aiko takes the train from St. Gallen (49 min). Meet at Zürich Airport, then 64 min together to Chapel Bridge.'::text)) where proposal_id=34`)
await db.query(`update proposal_member_route set result=jsonb_set(result,'{modes}',(select jsonb_agg(case when m->>'note' is not null then jsonb_set(m,'{note}','"No direct flight"') else m end) from jsonb_array_elements(result->'modes') m)) where proposal_id=34`)
await db.query(`update proposal_member_route set origin='Vienna' where origin='Wien'`)
const r=await db.query("select uid,nickname from profiles");console.log(r.rows)
await db.close()
