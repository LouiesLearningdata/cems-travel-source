import {collectPassOffers} from '../lib/pass-offers.mjs'

export const config={schedule:'0 6 * * *'}
export default async function(){
  const envId=process.env.CLOUDBASE_ENV_ID, key=process.env.CEMS_SERVICE_KEY
  if(!envId||!key)throw Error('Pass monitor requires CLOUDBASE_ENV_ID and CEMS_SERVICE_KEY')
  const endpoint='https://'+envId+'.api.tcloudbasegateway.com/v1/rdb/rest/rpc/cems_record_pass_check'
  const failed=await collectPassOffers(async data=>{
    const result=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(8000),redirect:'error'})
    if(!result.ok)throw Error('Saving official price check failed')
  })
  if(failed.length)throw Error('Checks incomplete: '+failed.join(', '))
}
