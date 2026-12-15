import type {BandGrouping} from './bandGroups'
import type {BandStats} from './distanceBands'
import {validDistance,webBudget,type Layer,type SourceRow,type Surface} from '../snap/snap'
import {workbook} from '../table/tableReport'

export type BandSelection={
  field:string,value:string,kind:string,from:number,to:number,all:boolean,count:number,overlap:number
  rows:{row:number,area:number,overlap:number}[]
}
export const selectionRange=(s:BandSelection)=>(s.all?'전체 구간 · ':'')+s.from+'~'+s.to+' m'

function check(s:BandSelection,allowEmpty=false){
  if((!allowEmpty&&!s.count)||s.rows.length!==s.count||s.count>webBudget.features||!validDistance(s.to)||
    !(s.from===0||validDistance(s.from))||s.from>=s.to)throw Error('선택 범위와 필지 수를 확인하세요.')
  let prior=0,total=0
  for(const {row,area,overlap} of s.rows){
    if(!Number.isSafeInteger(row)||row<=prior||!Number.isFinite(area)||area<=0||
      !Number.isFinite(overlap)||overlap<=0||overlap>area+Math.max(1e-6,area*1e-9))
      throw Error('원본 행과 선택 면적을 확인하세요.')
    prior=row
    total+=overlap
  }
  if(!Number.isFinite(s.overlap)||Math.abs(s.overlap-total)>Math.max(1e-6,total*1e-9))
    throw Error('선택 필지의 교차 면적 합계가 일치하지 않습니다.')
}

// 표시 문자열을 다시 비교하지 않고 집계할 때 기록한 필지를 사용한다.
export function bandSelection(stats:BandStats,report:BandGrouping,index:number,scope:number,allowEmpty=false):BandSelection|undefined{
  const group=report.groups[index],all=scope===-1
  if(!group||(!all&&!stats.bands[scope]))return
  const metric=all?group:group.bands[scope]
  if(!allowEmpty&&!metric.count)return
  const from=all?0:stats.bands[scope].from
  const to=all?stats.bands[stats.bands.length-1].to:stats.bands[scope].to
  const rows:BandSelection['rows']=[]
  for(const i of group.members){
    const {row,area,hits}=stats.rows[i]
    const overlap=all?hits.reduce((sum,n)=>sum+n,0):hits[scope]
    if(overlap>0)rows.push({row,area,overlap})
  }
  const result={field:report.field,value:group.value,kind:group.kind,from,to,all,rows,count:metric.count,overlap:metric.overlap}
  check(result,allowEmpty)
  return result
}

export function originalFace(source:SourceRow[]|undefined,row:number){
  const face=source?.[row-1]?.face
  if(face===undefined)throw Error('원본 필지의 도형을 확인하세요.')
  return face
}
const ratio=(overlap:number,area:number)=>Math.min(100,overlap*100/area)

export function parcelPackage(s:BandSelection,layer:Layer):Layer{
  check(s)
  if(layer.xyOnly===false)throw Error('2차원 필지 경계를 선택하세요.')
  const faces:Surface[]=[]
  const rows=s.rows.map(({row,area,overlap},face)=>{
    const shape=layer.faces[originalFace(layer.rows,row)]
    if(!shape)throw Error('원본 필지의 도형을 확인하세요.')
    faces.push(shape)
    return {face,values:{row_b:row,from_m:s.from,to_m:s.to,n_parcels:s.count,
      area_m2:area,overlap_m2:overlap,ratio_pct:ratio(overlap,area)}}
  })
  return {name:'구간 선택 필지',crs:layer.crs,wkt:layer.wkt,source:{size:0},xyOnly:true,faces,rows}
}

export function parcelWorkbook(s:BandSelection){
  check(s)
  return workbook([{
    title:'선택 필지',widths:[15,22,22,18],filter:true,
    rows:[['원본 행','필지 면적(㎡)','교차 면적(㎡)','교차 비율'],
      ...s.rows.map(({row,area,overlap})=>[row,area,overlap,{percent:ratio(overlap,area)}])]
  },{
    title:'선택 기준',widths:[25,48],rows:[
      ['항목','적용값'],['속성 열',s.field],['속성값',s.value],['자료형',s.kind],
      ['선택 범위',selectionRange(s)],['시작(m)',s.from],['끝(m)',s.to],['고유 필지 수',s.count],
      ['교차 면적 합계(㎡)',s.overlap],['면적 좌표계','EPSG:5186'],['비율 기준','선택 범위의 교차 면적 ÷ 필지 전체 면적']
    ]
  }])
}

export const groupColors=['#0054c8','#cb4500','#00825c','#922fa9','#9c284c','#007783','#805427','#444b5b']
export type BandComparison={groups:(BandSelection&{slot:number})[],count:number,overlap:number}
export type GroupSave={pick:BandComparison,clip:boolean,labels:boolean}
export type ParcelHighlight=BandSelection|BandComparison

// 같은 열의 서로 다른 그룹은 원본 행을 공유할 수 없다.
function totals(groups:BandComparison['groups']){
  const rows=new Set<number>(),slots=new Set<number>()
  const first=groups[0]
  let overlap=0
  for(const g of groups){
    check(g,true)
    if(!Number.isInteger(g.slot)||!groupColors[g.slot]||slots.has(g.slot)||g.field!==first.field||
      g.from!==first.from||g.to!==first.to||g.all!==first.all)throw Error('비교할 그룹 번호와 구간을 확인하세요.')
    slots.add(g.slot)
    for(const {row} of g.rows){
      if(rows.has(row))throw Error('원본 행이 여러 그룹에 있습니다.')
      rows.add(row)
    }
    overlap+=g.overlap
  }
  if(!groups.length||rows.size>webBudget.features||!Number.isFinite(overlap))throw Error('비교할 필지 수와 면적을 확인하세요.')
  return {count:rows.size,overlap}
}

// 빈 자리는 -1로 두어 중간 그룹을 해제해도 다른 그룹의 색과 번호를 유지한다.
export function compareBands(stats:BandStats,report:BandGrouping,indices:number[],scope:number):BandComparison|undefined{
  const groups:BandComparison['groups']=[]
  const used=new Set<number>()
  for(const [slot,index] of indices.entries()){
    if(index===-1)continue
    const pick=bandSelection(stats,report,index,scope,true)
    if(!pick||used.has(index))throw Error('비교할 속성값과 구간을 확인하세요.')
    used.add(index)
    groups.push({...pick,slot})
  }
  if(groups.length)return {groups,...totals(groups)}
}

export function verifyComparison({groups,count,overlap}:BandComparison){
  const total=totals(groups)
  if(count!==total.count||overlap!==total.overlap)throw Error('선택 그룹의 합계를 확인하세요.')
}
export function comparisonWorkbook(pick:BandComparison){
  verifyComparison(pick)
  const {groups,count,overlap}=pick
  const first=groups[0]
  return workbook([{
    title:'그룹 비교',widths:[14,32,12,16,22],
    rows:[['그룹 번호','속성값','자료형','고유 필지 수','교차 면적(㎡)'],
      ...groups.map(g=>[g.slot+1,g.value,g.kind,g.count,g.overlap]),
      ['선택 합계','','',count,overlap]]
  },{
    title:'선택 필지',widths:[14,15,22,22,18],filter:true,
    rows:[['그룹 번호','원본 행','필지 면적(㎡)','교차 면적(㎡)','교차 비율'],
      ...groups.flatMap(g=>g.rows.map(r=>[g.slot+1,r.row,r.area,r.overlap,{percent:ratio(r.overlap,r.area)}]))]
  },{
    title:'선택 기준',widths:[24,48],rows:[
      ['항목','적용값'],['속성 열',first.field],['선택 범위',selectionRange(first)],
      ['시작(m)',first.from],['끝(m)',first.to],['선택 그룹 수',groups.length],['고유 필지 수',count],
      ['교차 면적 합계(㎡)',overlap],['면적 좌표계','EPSG:5186'],['비율 기준','선택 범위의 교차 면적 ÷ 필지 전체 면적']
    ]
  }])
}
