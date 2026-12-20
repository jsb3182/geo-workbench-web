import {validate} from './validate'
import type {Location,Settings,Option} from './siteSource'
import {rooftops,design} from './blocks'
import {views,sight} from './sight'
import {sun,shade,daylight} from './light'
import {change,compareLots,parts} from './lots'
import {storm,roadRisk} from './water'

export function calculateSite(site:Location,s:Settings){
  const {grid,blocks,at}=site
  validate(grid,s)
  const base=rooftops(grid,blocks)
  const lots=s.lots.map(l=>parts(grid,l.polygons))
  const pos=sun(at,s.date,s.minute)
  const evaluate=(p:Option)=>{
    const extra=p.line.length?design(base,p.line,p.height):undefined
    const g=extra?rooftops(grid,[...blocks,extra]):base
    const visibility=views(g,s),line=sight(g,s)
    const lights=shade(g,pos)
    const day=daylight(g,at,s.date,s.interval,s.to,lots[0]?.weights)
    const coarse=daylight(g,at,s.date,s.interval*2,s.to,lots[0]?.weights)
    const water=grid.d===4?storm(g,{rain:s.rain,duration:s.duration,loss:s.loss},p.paved):null
    let open=0,unknown=0
    for(const v of lights){if(v===2)open+=grid.d**2;if(v===3)unknown+=grid.d**2}
    const road=water&&s.roads.length?water.frames.map(f=>{
      const {wet,dry,unknown}=roadRisk(g,s.roads,f.depth)
      return {wet,dry,unknown}
    }):null
    return {g,visibility,line,lights,day,coarse,water,road,shadow:pos.alt>0?open:null,unknown}
  }
  if(![10,30].includes(s.interval)||s.plan.length!==2)throw Error('시간 간격 또는 대안 수를 확인하세요.')
  const a=evaluate(s.plan[0]),b=evaluate(s.plan[1])
  const changes=Uint8Array.from(a.visibility.cells,(c,i)=>change(c,b.visibility.cells[i]))
  const rows=lots.map((lot,i)=>({id:s.lots[i].id,...compareLots(lot,a.visibility.cells,b.visibility.cells)}))
  return {a,b,pos,rows,changes,terrain:views(grid,s).area}
}
export type Study=ReturnType<typeof calculateSite>
export type PlanResult=Study['a']
export function metrics(v:PlanResult,i:number):[string,number|null][]{
  const f=v.water?.frames[i],r=v.road?.[i]
  return [['보임 ㎡',v.visibility.area[1]],['가려짐 ㎡',v.visibility.area[2]],['판단 불가 ㎡',v.visibility.area[3]],
    ['반경 밖 ㎡',v.visibility.area[0]],['그늘 ㎡',v.shadow],['누적 일조 분',v.day.unknown?null:v.day.total],
    ['최장 연속 일조 분',v.day.unknown?null:v.day.longest],['일조 미확인 분',v.day.unknown],
    ['침수 면적 ㎡',f?.area??null],['최대 수심 cm',f?100*f.max:null],
    ['최장 누적 침수 분',v.water?Math.max(...v.water.duration):null],['경로 겹침 m',r&&r.wet+r.dry>0?r.wet:null],
    ['경로 판단 불가 m',r?.unknown??null]]
}
export const num=(v:number|null|undefined)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('ko-KR',{maximumFractionDigits:2})
export const time=(v:number)=>[Math.floor(v/60),v%60].map(x=>String(x).padStart(2,'0')).join(':')
