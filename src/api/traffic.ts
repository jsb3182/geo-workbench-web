import {readSnapshot,type Stamp} from './snapshot'
import {zones,type Zone} from './trafficZones'
export {zones,type Zone}
export type Speeds=Stamp&{area:string,count:number,items:{road:string,speed:number,time:string,link:string}[]}
export function nearestZone([x,y]:number[]){
  const d=([,a,b]:readonly[string,number,number])=>Math.hypot(.8*(x-a),y-b)
  const zone=(Object.keys(zones) as Zone[]).sort((a,b)=>d(zones[a])-d(zones[b]))[0]
  if(d(zones[zone])>.04)throw Error('이 주변은 교통 조회 범위 밖입니다. 목록에서 가까운 도심을 선택하세요.')
  return zone
}
export async function traffic(zone:Zone,signal?:AbortSignal){
  const path='/traffic?zone='+zone
  if(!signal)return readSnapshot<Speeds>(path)
  signal.throwIfAborted()
  // 같은 권역의 수집본은 공유하므로 취소한 호출자만 대기에서 제외한다.
  return new Promise<Speeds>((resolve,reject)=>{
    const stop=()=>reject(signal.reason)
    signal.addEventListener('abort',stop,{once:true})
    readSnapshot<Speeds>(path).then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop))
  })
}
