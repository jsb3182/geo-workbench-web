import type {Building} from './streetData'

// 실제 층수와 별도로 외벽 텍스처의 반복 수만 정한다. 조회·계산·저장 속성은 바꾸지 않는다.
export function facadeBands(b:Building){
  if(b.floors||!b.heightSource||!b.height||b.height<2.8)return b.floors
  return Math.max(1,Math.min(100,Math.round(b.height/3.2)))
}
export type OfficialState='off'|'failed'|'unchanged'|'updated'|'auto'|'publicOnly'|'unavailable'
export const heightKeys=['record','floors','satellite','assumed'] as const
export const heightLegend={
  record:{title:'명시 높이',color:'#175da6'},
  floors:{title:'층수 환산',color:'#008574'},
  satellite:{title:'위성 추정',color:'#a05ab9'},
  assumed:{title:'6m 가정',color:'#cd6916'}
} as const

// 표고나 건물 식별자는 내보내지 않는다. 지도와 결과 파일에는 같은 분류와 건수만 전달한다.
export function heightStats(rows:Building[],state:OfficialState='off',uncounted=false){
  const counts={record:0,floors:0,satellite:0,assumed:0}
  let osm=0,added=0,corrected=0,extra=0,filled=0
  for(const b of rows){
    counts[b.heightSource??(b.registered?'record':b.floors?'floors':'assumed')]++
    if(b.supplemental)extra++
    if(b.publicHeight)filled++
    if(b.footprint==='osm')osm++
    if(b.footprint==='integrated'||b.footprint==='address')added++
    else if(b.official)corrected++
  }
  return {...(uncounted?{uncounted}:{}),counts,other:rows.length-osm-added,added,corrected,state,extra,filled}
}
export type Evidence=ReturnType<typeof heightStats>
export const heightSummary=(report:Evidence)=>heightKeys.map(k=>heightLegend[k].title+' '+report.counts[k]+'개').join(' · ')
export function officialNote(r:Evidence){
  return (r.uncounted?'건물 총건수 미제공 · 수신 범위 기준 · ':'')+sourceNote(r)
}
function sourceNote(r:Evidence){
  if(r.state==='unavailable')return '공개 건물 대조 실패 · 브이월드 자료만 사용'
  if(r.state==='auto'||r.state==='publicOnly'){
    const note=r.state==='publicOnly'?'브이월드 미수신 · ':''
    return note+'자동 보완 외곽 '+r.extra+'개 · 높이 보완 '+r.filled+'개'
  }
  if(r.state==='failed')return '국토부 조회 실패 · 기본 자료 유지'
  if(r.state==='unchanged')return '국토부 추가 반영 없음'
  return r.state==='updated'?'국토부 외곽 추가 '+r.added+'개 · 높이 보완 '+r.corrected+'개':''
}
