import type {XY} from '../../core/geo'
import type {Grid} from './sight'

// NOAA의 연중 각도·균시차·태양 적위 근사식. 동경 양수, 한국 표준시, 굴절 보정 전.
const rad=Math.PI/180
export function sun([lon,lat]:XY,date:string,minutes:number){
  const ms=Date.parse(date+'T00:00:00Z'),year=new Date(ms).getUTCFullYear()
  if(!Number.isFinite(ms)||year<2000||year>2100||new Date(ms).toISOString().slice(0,10)!==date||
    !(minutes>=0&&minutes<1440&&lon>=124&&lon<132.5&&lat>=32&&lat<40))
    throw Error('한국 표준시와 분석 날짜를 확인하세요. 2000~2100년을 지원합니다.')
  const start=Date.UTC(year,0,1),days=(Date.UTC(year+1,0,1)-start)/86400000
  const a=Math.PI*2*((ms-start)/86400000+minutes/1440-.5)/days
  const {cos:c,sin:s}=Math
  const eq=229.18*(.000075+.001868*c(a)-.032077*s(a)-.014615*c(2*a)-.040849*s(2*a))
  const dec=.006918-.399912*c(a)+.070257*s(a)-.006758*c(2*a)+.000907*s(2*a)-.002697*c(3*a)+.00148*s(3*a)
  const h=(minutes/4+eq/4+lon-135-180)*rad,p=lat*rad
  const alt=Math.asin(s(p)*s(dec)+c(p)*c(dec)*c(h))/rad
  const az=(540+Math.atan2(s(h),c(h)*s(p)-Math.tan(dec)*c(p))/rad)%360
  return {alt,az}
}
// 0 야간, 1 범위 안에 차폐 없음, 2 그늘, 3 결측, 4 건물 내부. 영역 밖 차폐는 판단하지 않는다.
export function shade(g:Grid,{alt,az}:{alt:number,az:number}){
  const out=new Uint8Array(g.z.length)
  if(alt<=0)return out
  const ux=Math.sin(az*rad),uy=-Math.cos(az*rad),m=Math.max(Math.abs(ux),Math.abs(uy))
  const rise=g.d*Math.tan(alt*rad)/m,roof=g.roof??g.z,n=g.n
  const ray=[]
  for(let j=1;j<n;j++)ray.push([Math.round(j*ux/m),Math.round(j*uy/m),j*rise])
  for(let i=0;i<out.length;i++){
    if(!Number.isFinite(roof[i])){out[i]=3;continue}
    if((g.owner?.[i]??-1)!==-1){out[i]=4;continue}
    const x=i%n,y=Math.floor(i/n)
    out[i]=1
    for(const [dx,dy,dz] of ray){
      if(x+dx<0||x+dx>=n||y+dy<0||y+dy>=n)break
      const z=roof[i+dx+dy*n]
      if(!Number.isFinite(z)){out[i]=3;break}
      if(z>=g.z[i]+dz-1e-7){out[i]=2;break}
    }
  }
  return out
}
export function daylight(g:Grid,site:XY,date:string,interval:number,target:number,weights?:Float64Array){
  if(![10,20,30,60].includes(interval)||!Number.isInteger(target)||target<0||target>=g.z.length)
    throw Error('일조 간격과 지점을 확인하세요.')
  let total=0,longest=0,run=0,unknown=0
  const rows=[]
  for(let i=0;i<1440;i+=interval){
    const pos=sun(site,date,i+interval/2)
    if(pos.alt<=0)continue
    const state=shade(g,pos)
    if(state[target]===1){total+=interval;run+=interval;longest=Math.max(run,longest)}
    else{run=0;if(state[target]>2)unknown+=interval}
    let shadow=0,gap=0
    for(let j=0;j<state.length;j++){
      const area=weights?weights[j]:g.d*g.d
      if(state[j]===2)shadow+=area
      if(state[j]>2)gap+=area
    }
    rows.push({minute:i,shadow,gap})
  }
  return {total,longest,unknown,rows}
}
export function delta(a:number|null,b:number|null){return a===null||b===null?null:b-a}
