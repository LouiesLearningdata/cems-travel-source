import { parsePeerRouteArgs,peerRouteEvidence } from '../../shared/routeStories.js';
import { pg } from './gateway.js';

/** Recheck browser-supplied peer observations with the caller's current token. */
export async function currentPeerEvidence<T extends {tool:string;args?:unknown;ok:boolean;data?:unknown;error?:string}>(observations:T[],token:string):Promise<T[]> {
 const result:T[]=[];
 for(const item of observations){
  if(item.tool!=='search_peer_routes'){result.push(item);continue;}
  const next={...item};delete next.data;delete next.error;
  try{const args=parsePeerRouteArgs(item.args||{});const data=await pg<unknown>('/rpc/cems_route_knowledge',token,{method:'POST',body:JSON.stringify({p_query:args.query,p_country:args.country||''})});next.data=peerRouteEvidence(data);next.ok=true;}
  catch{next.ok=false;next.error='Current route access could not be verified. Do not reuse an older copy.';}
  result.push(next);
 }
 return result;
}
