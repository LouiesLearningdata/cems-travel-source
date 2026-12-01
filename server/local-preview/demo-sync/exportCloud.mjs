// Read-only export of one CloudBase account's travel data for the local demo account.
// Uses the locally installed CloudBase MCP (already logged in) and only runs SELECT queries.
// Usage: node exportCloud.mjs <cloudbase-mcp cli.cjs> <output.json>
import {Client} from '../../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import {StdioClientTransport} from '../../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js'
import {writeFile} from 'node:fs/promises'

const [cli,output]=process.argv.slice(2)
if(!cli||!output)throw Error('usage: node exportCloud.mjs <cli.cjs> <output.json>')
const EMAIL='demo@example.invalid'
const client=new Client({name:'cems-demo-export',version:'1.0.0'})
await client.connect(new StdioClientTransport({command:process.execPath,args:[cli],stderr:'ignore'}))
async function sql(text){
 if(!/^\s*(WITH|SELECT)\b/i.test(text))throw Error('read-only queries only')
 const result=await client.callTool({name:'queryPgDatabase',arguments:{action:'sql',sql:text,limit:200}})
 const body=JSON.parse(result.content.find(c=>c.type==='text').text)
 if(!body.success)throw Error(body.message)
 return body.data.rows
}
const one=async text=>{const rows=await sql(text);return rows[0]?.j?JSON.parse(rows[0].j):null}
const uid=(await sql(`SELECT sub FROM auth.users WHERE lower(email)='${EMAIL}'`))[0]?.sub
if(!uid)throw Error('account not found')
const q=(t)=>t.replaceAll(':uid',`'${uid}'`)
const data={
 exportedAt:new Date().toISOString(),sourceEmail:EMAIL,
 profile:await one(q(`SELECT row_to_json(p)::text j FROM profiles p WHERE uid=:uid`)),
 groups:await one(q(`SELECT json_agg(json_build_object('id',g.id,'name',g.group_name,'owner',g.owner_id=:uid,'members',(SELECT json_agg(json_build_object('uid',m.user_id,'nickname',pr.nickname)) FROM group_member m LEFT JOIN profiles pr ON pr.uid=m.user_id WHERE m.group_id=g.id)))::text j FROM group_info g WHERE g.id IN (SELECT group_id FROM group_member WHERE user_id=:uid)`)),
 proposals:await one(q(`SELECT json_agg(row_to_json(p) ORDER BY p.start_date)::text j FROM travel_proposal p WHERE p.group_id IN (SELECT group_id FROM group_member WHERE user_id=:uid)`)),
 itinerary:await one(q(`SELECT json_agg(json_build_object('proposal_id',proposal_id,'date',itinerary_date,'category',category,'content',content,'sort_order',sort_order,'detail',detail,'source',source) ORDER BY proposal_id,itinerary_date,sort_order)::text j FROM travel_itinerary WHERE proposal_id IN (SELECT id FROM travel_proposal WHERE group_id IN (SELECT group_id FROM group_member WHERE user_id=:uid))`)),
 memberInfo:await one(q(`SELECT json_agg(row_to_json(i))::text j FROM trip_member_info i WHERE i.user_id=:uid`)),
 schedule:[],busy:[],
}
for(let offset=0;;offset+=100){const rows=await one(q(`SELECT json_agg(row_to_json(s))::text j FROM (SELECT * FROM user_schedule WHERE user_id=:uid ORDER BY id LIMIT 100 OFFSET ${offset}) s`));if(!rows)break;data.schedule.push(...rows);if(rows.length<100)break}
for(let offset=0;;offset+=100){const rows=await one(q(`SELECT json_agg(row_to_json(s))::text j FROM (SELECT * FROM schedule_busy WHERE user_id=:uid ORDER BY id LIMIT 100 OFFSET ${offset}) s`));if(!rows)break;data.busy.push(...rows);if(rows.length<100)break}
await writeFile(output,JSON.stringify(data,null,1))
console.log(JSON.stringify({proposals:data.proposals?.length,itinerary:data.itinerary?.length,schedule:data.schedule.length,busy:data.busy.length,groups:data.groups?.length}))
await client.close()
