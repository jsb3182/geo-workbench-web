import {groupKey,type GroupKey} from '../../core/groupKey'
import type {BandStats} from './distanceBands'
import type {SourceRow} from '../snap/snap'

type Metric={count:number,overlap:number}
type BandGroup=Metric&{value:string,kind:string,bands:Metric[],members:number[]}
export type BandGrouping={field:string,groups:BandGroup[]}

function text(value:string){
  if(value.length>32767||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(value))
    throw Error('엑셀에 넣을 수 없는 긴 문자열이나 제어 문자가 있습니다. 다른 열을 선택하세요.')
  return value
}
function label(key:GroupKey){
  if(key===null)return {value:'빈 값',kind:'없음'}
  if(typeof key==='boolean')return {value:key?'참':'거짓',kind:'논리'}
  return {value:text(String(key)),kind:typeof key==='number'?'숫자':'문자'}
}
function empty():Metric{return {count:0,overlap:0}}
function add(a:Metric,b:Metric){
  a.count+=b.count
  a.overlap+=b.overlap
}
function check(a:Metric,b:Metric){
  if(a.count!==b.count||!Number.isFinite(a.overlap)||Math.abs(a.overlap-b.overlap)>Math.max(1e-6,b.overlap*1e-9))
    throw Error('속성별 합계가 거리 구간 결과와 다릅니다. 다시 계산하세요.')
}

export function verifyGroups(stats:BandStats,report:BandGrouping){
  const totals=stats.bands.map(empty),unique=empty()
  for(const group of report.groups){
    if(group.bands.length!==totals.length)throw Error('구간 합계를 확인하세요.')
    add(unique,group)
    group.bands.forEach((m,i)=>add(totals[i],m))
  }
  check(unique,{count:stats.rows.length,overlap:stats.overlap})
  totals.forEach((m,i)=>check(m,stats.bands[i]))
}

// 필지 번호는 도형 순서가 아니라 빈 도형을 포함한 원본의 1부터 시작하는 행 번호다.
export function groupBands(stats:BandStats,source:SourceRow[],field:string):BandGrouping{
  if(!source.some(r=>Object.hasOwn(r.values,field)))throw Error('대상 레이어의 기준 열을 확인하세요.')
  const groups=new Map<GroupKey,BandGroup>()
  for(const [i,{row,hits}] of stats.rows.entries()){
    const original=source[row-1]
    if(!original)throw Error('필지의 원본 행을 확인하세요.')
    const key=groupKey(original.values,field)
    let group=groups.get(key)
    if(!group){
      group={...label(key),...empty(),bands:stats.bands.map(empty),members:[]}
      groups.set(key,group)
    }
    group.members.push(i)
    group.count++
    for(const [i,amount] of hits.entries()){
      if(amount===0)continue
      group.bands[i].count++
      group.bands[i].overlap+=amount
      group.overlap+=amount
    }
  }
  const report={field:text(field),groups:[...groups.values()].sort((a,b)=>b.overlap-a.overlap)}
  verifyGroups(stats,report)
  return report
}
