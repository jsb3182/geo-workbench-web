import type {Nearby,Facility} from './nearby'
import type {Feature} from 'geojson'
import type {XY} from '../../core/geo'
import {zones,type Zone} from '../../api/trafficZones'
import {deviceLocation,followUp} from './dialogue'
import {parseParcelsQuestion,type Intent} from './parcelAnalysis'
import {understand,endpointName,type Plan} from './spatial'
import {themeCommand,type ThemeCommand} from './themeCommand'

export type Place={point:XY,title:string}
export type Pair=[Place,Place]
export type Layer=WeakRef<Feature[]>|'sample'
export type Action=Plan&{roadOrder?:'new'|'previous',near?:Facility,nextDistance?:'line'|'route',oneOnly?:boolean,siting?:boolean,selected?:Place,pair?:Pair,comparison?:boolean,zone?:Zone}
export type Task=Action|ThemeCommand
export type Context={
  nearby?:Nearby,pair?:Pair,method?:'line'|'route',previous?:XY,
  aggregate?:{plan:Intent,layer:Layer,anchor?:Place}
}
type Method='직선거리'|'도로 최단거리'|''
export type Draft={kind:'lookup',tool:'position'|'place'|'traffic'}|{kind:'path',start?:string,end?:string,method:Method}|{kind:'radius',center:string}
export type Answer={reply:{text:string,suggestions?:string[],source?:Facility|'응급실'}}|{query:string,plan:Task|Intent,continued?:boolean,assembled?:boolean,choose?:boolean}|{draft:Draft}|{help:true}|{locate:true}

export function sensitive(text:string){
  const value=text.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'')
  return /인증키|인증번호|비밀번호|비번|접근키|비밀키|토큰|api[-_]?(?:key|키)|password|bearer|privatekey|sk-[a-z0-9_-]{16,}|[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?:01|\+?82[-.(]?0?1)[016789][-.)\s]?\d{3,4}[-.\s]?\d{4}|\d{6}-?[1-8]\d{6}|주민등록번호|주민번호|\S+@\S+\.\S+/i.test(value)
}

export function direction(draft:Draft){
  if(draft.kind==='lookup')return (draft.tool==='traffic'?'교통을 조회할':draft.tool==='position'?'좌표를 확인할':'찾고 싶은')+' 장소를 알려 주세요.'
  if(draft.kind==='radius')return draft.center+' 기준으로 반경을 얼마나 그릴까요?'
  if(!draft.start)return (draft.end?draft.end+'까지 이동합니다. ':'')+'출발지를 알려 주세요.'
  return draft.start+'에서 출발합니다. 도착지를 알려 주세요.'
}

const method=(v:string):Method=>!v?'':v.includes('직선')?'직선거리':'도로 최단거리'
const clean=(s:string)=>s.trim().replace(/[?!？.]+$/,'').replace(/\s+/g,' ')
  .replace(/\s*(?:좀\s*)?(?:알려|봐|계산해|구해|그려|해)\s*(?:줘요?|주세요|줄래요?)$/,'').trim()
// 도심 이름이 명확하면 장소 검색이나 좌표 전달 없이 기존 고정 권역을 사용한다.
function trafficZone(input:string):Action|undefined{
  const q=clean(input).replaceAll(' ','')
  const match=q.match(/^([가-힣]+?)(?:도심)?(?:교통(?:상황|정보|소통)?|차막혀)(?:은|는|이|가)?(?:어때요?|조회|보여줘|확인해줘)?$/)
  if(!match)return
  const zone=(Object.keys(zones) as Zone[]).find(k=>zones[k][0].replace(/ 도심$/,'').replaceAll(' ','')===match[1])
  if(zone)return {tool:'traffic',a:zones[zone][0],zone}
}

function incomplete(input:string,context:Context):Draft|undefined{
  const q=clean(input)
  const bare=/^(길찾기|길 찾기|직선\s*거리|도로\s*(?:최단\s*)?거리|최단\s*(?:거리|경로)|거리)$/.exec(q)
  if(bare&&(!context.pair||q==='거리'||q.replace(' ','')==='길찾기'))
    return {kind:'path',method:q==='거리'||q.replace(' ','')==='길찾기'?'':method(q)}
  const part=q.match(/^(.+?)(에서|부터|까지)\s*(직선\s*거리|도로\s*(?:최단\s*)?거리|최단\s*(?:거리|경로)|길\s*찾기|거리)?$/)
  if(part&&!/에서|부터|까지|→|->/.test(part[1])){
    const place=endpointName(part[1])
    return {kind:'path',...(part[2]==='까지'?{end:place}:{start:place}),method:method(part[3]==='거리'?'':part[3])}
  }
  const way=q.match(/^(.+?)(?:으로|로) 가는 길$/)
  if(way&&!/에서|부터|까지/.test(way[1]))return {kind:'path',end:endpointName(way[1]),method:'도로 최단거리'}
  if(/(?:\d|반|[십백천만])\s*(?:km|m|미터|킬로|키로)/i.test(q))return
  const radius=q.match(/^(.+?)\s*(?:반경|버퍼|반지름)$/)
  if(radius)return {kind:'radius',center:endpointName(radius[1])}
}

// 조각을 합친 질문도 일반 질문과 같은 해석기를 통과해야 한다. 확인 전에는 장소를 조회하지 않는다.
function complete(input:string,draft:Draft):Answer{
  const q=clean(input)
  if(draft.kind==='lookup'){
    const a=endpointName(q)
    const query=a+({position:' 좌표',place:' 찾아줘',traffic:' 교통 상황'}[draft.tool])
    return {query,plan:trafficZone(query)??understand(query),assembled:true}
  }
  if(draft.kind==='radius'){
    const query=draft.center+' 반경 '+q.replace(/^반경\s*/,'')
    const plan=understand(query)
    if(plan.tool!=='buffer'||plan.a!==(draft.center==='여기'?'':draft.center))throw Error('거리 한 개만 적어 주세요. 예를 들어 500m 또는 1km입니다.')
    return {query,plan,assembled:true}
  }
  const m=draft.start?q.match(/^(.+?)(?:까지)?\s*(직선\s*거리|도로\s*(?:최단\s*)?거리|최단\s*(?:거리|경로))?$/):q.match(/^(.+?)(?:에서|부터)?$/)
  if(!m||/에서|부터|까지|경유|거쳐|왕복|말고|또는|아니|삭제|전송|공유|취소|지워|무시|제외/.test(m[1]))
    throw Error('장소 한 곳만 입력하거나 추가 질문을 취소하세요.')
  const place=endpointName(m[1])
  const start=draft.start||place
  if(!draft.start&&!draft.end)return {draft:{...draft,start}}
  const end=draft.end||place
  const way=method(m[2])||draft.method
  const query=(start+'에서 '+end+'까지 '+way).trim()
  return {query,plan:understand(query),assembled:true}
}

export function interpret(query:string,context:Context,draft?:Draft):Answer{
  if(query.length>160||/[\x00-\x1f]/.test(query))throw Error('질문은 한 줄에 160자 이내로 적어 주세요.')
  if(deviceLocation(query)){
    if(draft)throw Error('추가 질문을 취소하고 “내 위치 조회”를 먼저 실행하세요.')
    return {locate:true}
  }
  const theme=themeCommand(query)
  if(theme){
    if(draft)throw Error('추가 질문을 취소한 다음 레이어를 변경하세요.')
    return {query,plan:theme}
  }
  if(draft)return complete(query,draft)
  const q=clean(query).replaceAll(' ','')
  if(/^(안녕(?:하세요)?|도움말|사용법|기능안내|뭐(?:가|를)?할수있(?:어|나요)|뭘할수있(?:어|나요)|어떻게써요?|무엇을할수있나요)$/.test(q))return {help:true}
  const zone=trafficZone(query)
  if(zone)return {query,plan:zone}
  const missing=incomplete(query,context)
  if(missing)return {draft:missing}
  const {pair,aggregate,previous,method}=context
  const reverse=/^(?:그럼)?(?:반대로|거꾸로|방향바꾸기|방향바꿔줘)$/.test(q)
  const follow=reverse?{pair:method||'route',reverse:true} as const:followUp(query)
  if(!follow){
    const plan=parseParcelsQuestion(query)
    if(plan?.scope==='previous'&&/^도착지/.test(query))return {query,plan:{...plan,scope:'place',place:'도착지'}}
    return {query,plan:plan??understand(query)}
  }
  if('pair' in follow){
    if(!pair)throw Error('거리 비교를 시작하려면 두 장소를 입력하세요. 예를 들어 “서울역에서 용산역까지 직선거리”라고 물어보세요.')
    const [a,b]=follow.reverse?[pair[1],pair[0]]:pair
    return {query,plan:{tool:follow.pair,a:a.title,b:b.title,pair:[a,b]}}
  }
  if('metric' in follow){
    if(!aggregate){
      const standalone=parseParcelsQuestion(query)
      if(standalone)return {query,plan:standalone}
      throw Error('먼저 “현재 화면 필지 수”처럼 대상과 집계를 함께 알려 주세요.')
    }
    return {query,plan:{...aggregate.plan,metric:follow.metric},continued:true}
  }
  if(aggregate?.plan.radius){
    if(!Number.isInteger(follow.radius))throw Error('필지 분석의 반경은 정수 미터로 알려 주세요.')
    return {query,plan:{...aggregate.plan,radius:follow.radius},continued:true}
  }
  if(!previous)throw Error('어디를 중심으로 그릴까요? “여기 반경 500m”처럼 장소를 함께 적어 주세요.')
  return {query,plan:{tool:'buffer',a:'거기',radius:follow.radius}}
}
