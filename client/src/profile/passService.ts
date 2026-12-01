import {db} from '@/utils/cloudbase'
import {rpc} from '@/travel/service'
import {withResidence,type OwnedPass,type PassProduct} from '../../../server/shared/transportPasses'

export interface PassOffer {id:string;product:PassProduct;detail:string;url:string;starts_at:string;ends_at:string;activation_months:number|null;checked_at:string}
export async function walletFor(uid:string):Promise<OwnedPass[]> {
  if(!uid)return []
  const [{data,error},semester]=await Promise.all([
    db.from('cems_pass_wallet').select('id,product,starts,ends,activate_by,days_left,version').eq('owner_id',uid).order('product'),
    db.from('cems_semester').select('data').eq('owner_id',uid).order('updated_at',{ascending:false}).limit(1)])
  if(error)throw new Error(error.message)
  return withResidence(data??[],semester.data?.[0]?.data?.countryCode)
}
export function editPass(pass:OwnedPass,remove=false){
  return rpc<void>('cems_edit_pass',{p_id:pass.id,p_version:pass.version,p_product:pass.product,p_starts:pass.starts||null,
    p_ends:pass.ends||null,p_activate_by:pass.activate_by||null,p_days_left:pass.days_left,p_remove:remove})
}
export const passOffers=()=>rpc<PassOffer[]>('cems_my_pass_reminders')
export const dismissOffer=(id:string)=>rpc<void>('cems_dismiss_pass_offer',{p_id:id})
