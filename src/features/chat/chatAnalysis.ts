import type {Feature} from 'geojson'
import {feature,xy,type XY} from '../../core/geo'
import type {createRoadClient} from '../roads/roadClient'
import type {PlaceChoice,PlaceTrip} from '../map/placeChoice'
import {addressLookup,placePage,type PlaceResult} from '../../api/vworld'
import {nearestZone,traffic,zones,type Zone,type Speeds} from '../../api/traffic'
import {circle,straight,surface} from './spatial'
import {findNearby,scanNearby,type Facility} from './nearby'
import {compareRoads,type RoadComparison} from './facilityRoads'
import {compareCafeSites,type CafeStat} from './cafeSiting'
import {sensitive,type Action,type Context,type Place,type Pair} from './chatPlan'

export const landmarks:Record<string,XY>={'서울역':[126.9707,37.5547],'용산역':[126.9648,37.5298],'서울시청':[126.9784,37.5664],'강남역':[127.0276,37.4981],'부산역':[129.0414,35.115]}
const fmt=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:2})
export const distance=(m:number)=>m>=1000?fmt(m/1000)+' km':fmt(m)+' m'
export const names={route:'도로 최단거리',line:'직선거리',area:'표시된 면의 합계',buffer:'반경 그리기',position:'좌표 확인',place:'장소 찾기',traffic:'도심 교통소통'}

type Environment={
  roads:ReturnType<typeof createRoadClient>,pickPlace:PlaceChoice,token:string,
  focus?:XY,features:Feature[],context:Context,progress:(s:string)=>void
}
export type Result={
  roadComparison?:RoadComparison
  stats?:CafeStat[],source?:Facility,suggestions?:string[]
  text:string,rows?:Feature[],context:Context,route?:boolean,zone?:Zone,speeds?:Speeds,retry?:boolean
}

export function namedPlace(row:PlaceResult,detailNeeded=true):Place{
  const detail=row.road||row.parcel||(detailNeeded?'위도 '+row.lat.toFixed(6)+', 경도 '+row.lon.toFixed(6):'')
  return {point:[row.lon,row.lat],title:detail?row.address+' ('+detail+')':row.address}
}

async function lookup(env:Environment,name:string|undefined,signal:AbortSignal,purpose:string,focus:XY|undefined,allowTrip:boolean):Promise<Place|PlaceTrip>{
  signal.throwIfAborted()
  if(name==='출발지'||name==='도착지'){
    if(!env.context.pair)throw Error('먼저 출발지와 도착지를 정해 거리를 분석하세요.')
    return env.context.pair[name==='출발지'?0:1]
  }
  const previous=env.context.previous
  if(/^(거기|그곳|그 지점|방금 위치)$/.test(name||'')){
    if(!previous)throw Error('먼저 장소를 찾거나 경로를 분석하세요.')
    return {point:previous,title:'직전 위치'}
  }
  if(!name||/^(여기|현재|중심|이곳|여기서|지도 중심|현재 위치|현 위치|지금)$/.test(name)){
    if(!focus)throw Error('지도가 준비된 뒤 다시 시도하세요.')
    return {point:focus,title:'지도 중심'}
  }
  if(Object.hasOwn(landmarks,name))return {point:landmarks[name],title:name}
  if(!env.token)throw Error('실제 장소 검색은 브이월드 지도가 필요합니다. 예제로 서울역과 용산역을 사용해 보세요.')
  if(sensitive(name)||name.length>60||/[<>{}@]|\d+\.\d+|\d{7,}/.test(name))throw Error('국내 장소명이나 주소를 한 곳씩 입력하세요.')
  if(/(로|길|동|리|가)\s+\d/.test(name)){
    const row=await addressLookup(env.token,/(로|길)\s+\d/.test(name)?'ROAD':'PARCEL',name,undefined,signal)
    return {point:[row.lon,row.lat],title:row.address}
  }
  const first=await placePage(env.token,name,1,signal)
  signal.throwIfAborted()
  const selected=await env.pickPlace(first,name,purpose,signal,allowTrip?'optional':'single')
  return 'points' in selected?selected:namedPlace(selected.row,selected.rows.length>1)
}

export async function findPlace(env:Environment,name:string|undefined,signal:AbortSignal,purpose:string){
  const place=await lookup(env,name,signal,purpose,env.focus,false)
  if('points' in place)throw Error('기준점 한 곳을 선택하세요.')
  return place
}

async function comparePlaces(env:Environment,pair:Pair,road:boolean,signal:AbortSignal):Promise<Result>{
  const [a,b]=pair
  const label=a.title+' → '+b.title
  const context:Context={pair,method:road?'route':'line',previous:b.point}
  let line=[a.point,b.point],text:string
  if(road){
    env.progress('자동차 도로의 최단거리를 계산합니다.')
    try{
      const [path]=await env.roads.paths(a.point,[b.point],signal,env.progress)
      signal.throwIfAborted()
      if('error' in path)throw Error(path.error)
      line=path.line
      text='도로 최단거리 '+distance(path.meters)+'입니다. 출발지와 도로 사이 '+path.startGap+' m, 도착지와 도로 사이 '+path.endGap+' m는 제외했습니다.'
    }catch(e){
      if(signal.aborted||e instanceof DOMException&&e.name==='AbortError')throw e
      // 양쪽이 확정된 뒤에만 재질문 대상을 바꾼다. 경로를 만들지 못하면 지도는 유지한다.
      const reason=e instanceof Error?e.message:'도로망을 열지 못했습니다.'
      return {context,retry:true,text:label+'\n'+reason+' “직선으로는?”이라고 이어서 물어보세요.'}
    }
  }else text='직선거리 약 '+distance(straight(a.point,b.point))+'입니다.'
  const rows=[feature({type:'LineString',coordinates:line},{osm:road,analysisLine:true}),
    ...[a.point,b.point].map((p,i)=>feature({type:'Point',coordinates:p},{terminal:i?'end':'start'}))]
  return {text:label+'\n'+text,rows,context,route:road}
}

async function speedsAt(env:Environment,plan:Action,signal:AbortSignal,chosen?:Zone):Promise<Result>{
  const place=chosen?undefined:await findPlace(env,plan.a,signal,'교통 기준점')
  signal.throwIfAborted()
  const zone=chosen??nearestZone(place!.point)
  env.progress('저장된 교통 자료를 읽습니다.')
  const speeds=await traffic(zone,signal)
  signal.throwIfAborted()
  const [name,x,y]=zones[zone]
  const label=name.replace(/ 도심$/,'')+' 도심'
  let text=speeds.count?label+' '+fmt(speeds.count)+'개 링크 중 최근 수집한 '+speeds.items.length+'건입니다. 같은 분에는 저속 구간부터 표시합니다.':
    label+'에서 조회된 교통 자료가 없습니다.'
  if(place&&plan.a)text=place.title+' 기준\n'+text
  return {text,zone,speeds,context:{previous:place?.point??[x,y]}}
}

// 결과를 돌려줄 때까지 지도나 대화 기록을 직접 수정하지 않는다.
export async function analyze(env:Environment,plan:Action,signal:AbortSignal,checked:boolean,chosen?:Zone):Promise<Result|PlaceTrip>{
  signal.throwIfAborted()
  if(plan.tool==='traffic')return speedsAt(env,plan,signal,chosen??plan.zone)
  if(plan.tool==='area'){
    const {count,total}=surface(env.features)
    const text='지도 결과의 면 '+fmt(count)+'개 합계는 약 '+fmt(total)+' m² ('+fmt(total/10000)+' ha, 약 '+fmt(total*0.3025)+'평)입니다. 겹친 부분은 각각 계산했습니다.'
    return {text,context:{previous:env.context.previous}}
  }
  if(plan.near&&plan.radius){
    if(!env.token)throw Error('주변 장소를 찾으려면 브이월드 지도를 연결해 주세요.')
    const center=plan.selected??await findPlace(env,plan.a,signal,'주변 검색 기준점')
    if(plan.roadOrder){
      const last=env.context.nearby
      const search=plan.roadOrder==='previous'?last?.roadSearch:await scanNearby(env.token,plan.near,center,plan.radius,signal)
      if(!search||search.center!==center||plan.roadOrder==='previous'&&(last?.radius!==plan.radius||last.term!==plan.near))
        throw Error('검색 조건이 달라졌습니다. 주변 장소를 다시 찾아 주세요.')
      const result=await compareRoads(search,env.roads,signal,env.progress)
      const label=center.title+' 반경 '+distance(plan.radius)+' · '+plan.near+' '+search.found.length+'곳 · 경로 '+result.routes.length+'곳'
      return {context:{previous:center.point},source:plan.near,roadComparison:result,route:!!result.routes.length,
        text:label+'\n'+result.summary}
    }
    if(plan.siting){
      if(plan.near!=='카페')throw Error('입지 비교는 카페만 지원합니다.')
      const other=plan.b?await findPlace(env,plan.b,signal,'두 번째 입지 후보'):undefined
      if(other&&straight(center.point,other.point)<1)throw Error('같은 위치입니다. 서로 다른 두 후보를 선택하세요.')
      const sites=[]
      for(const point of other?[center,other]:[center]){
        signal.throwIfAborted()
        env.progress('입지 후보 주변의 카페를 집계하고 있습니다.')
        sites.push(await scanNearby(env.token,'카페',point,plan.radius,signal))
      }
      signal.throwIfAborted()
      const result=compareCafeSites(sites,plan.radius)
      return other?{...result,context:{},suggestions:['지도 중심 주변 카페']}:
        {...result,context:{previous:center.point,nearby:{items:[],center,term:'카페',radius:plan.radius,siting:true}},
          suggestions:['그럼 카페는?','그럼 지하철역은?']}
    }
    signal.throwIfAborted()
    env.progress('주변 장소를 거리순으로 정리하고 있습니다.')
    return findNearby(env.token,plan.near,center,plan.radius,signal,plan.oneOnly)
  }
  const two=plan.tool==='route'||plan.tool==='line'
  const allowTrip=!checked&&(two||plan.tool==='place'||plan.tool==='position')
  const a=plan.selected??plan.pair?.[0]??await lookup(env,plan.a,signal,two?'출발지':names[plan.tool],env.focus,allowTrip)
  signal.throwIfAborted()
  if('points' in a)return a
  if(two){
    const b=plan.pair?.[1]??await lookup(env,plan.b,signal,'도착지',env.focus,allowTrip)
    signal.throwIfAborted()
    if('points' in b)return b
    return comparePlaces(env,[a,b],plan.tool==='route',signal)
  }
  const rows=[feature({type:'Point',coordinates:a.point})]
  let text:string
  if(plan.tool==='buffer'){
    const r=plan.radius!
    rows.push(feature({type:'Polygon',coordinates:[circle(a.point,r)]}))
    text=a.title+' 기준 반경 '+distance(r)+'를 표시했습니다. 표시한 다각형 면적은 약 '+fmt(surface(rows).total)+' m²입니다.'
  }else{
    const [x,y]=xy(a.point,4326,5186)
    text=a.title+'\n경도 '+a.point[0].toFixed(6)+' / 위도 '+a.point[1].toFixed(6)+'\n중부원점 EPSG:5186\nX '+fmt(x)+' m / Y '+fmt(y)+' m'
  }
  const endpoint=plan.a==='출발지'||plan.a==='도착지'
  return {text,rows,context:{...(endpoint?env.context:{}),previous:a.point}}
}
