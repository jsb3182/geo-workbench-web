<script setup lang="ts">
import {siteInputs} from './features/site/inputs'
import {provide,computed,toRaw,onBeforeUnmount,onMounted,ref,nextTick,watch,defineAsyncComponent,shallowRef} from 'vue'
import {Layers3,MapPin,Scan,FileDown,Waypoints,Search,Download,ChevronRight,PanelLeft,Flag,Locate,Combine,X,FolderOpen,FileSpreadsheet} from 'lucide-vue-next'
import WorkbenchHeader from './shell/WorkbenchHeader.vue'
import StatusBar from './shell/StatusBar.vue'
import type {Feature} from 'geojson'
import BatchPanel from './features/table/BatchPanel.vue'
import SnapPanel from './features/snap/SnapPanel.vue'
import type {StatsRequest} from './features/chat/quickMap'
import SpatialChat from './features/chat/SpatialChat.vue'
import type {ThemeCommand} from './features/chat/themeCommand'
import RoadContext from './features/roads/RoadContext.vue'
import RouteChat from './features/roads/RouteChat.vue'
import MapView from './features/map/MapView.vue'
import {layers} from './features/map/themes'
import PlacePicker from './features/map/PlacePicker.vue'
import type {DistanceReport} from './features/map/distanceReader'
import {createRoadClient} from './features/roads/roadClient'
import {usePlaceChoice} from './features/map/placeChoice'
import {xy,sample,center,feature,type XY} from './core/geo'
import {request} from './api/client'
import {parseParcels} from './features/parcels/parcels'
import ParcelProgress from './features/parcels/ParcelProgress.vue'
import {createSearch,lotLabel,orderedRows,stopSearch,collectParcels,batchReader,requestIds,type ParcelSearch} from './features/parcels/parcelSearch'
import {correctSearch} from './features/parcels/parcelCorrection'
import {publicMapKey,publicHost,publicUsage,publicQueries,publicBatchLimit,publicRemaining,validKey,addressLookup,placePage,type PlaceResult,dataLookup,lookupParcel,polygonFilter} from './api/vworld'
const DistanceReview=defineAsyncComponent(()=>import('./features/map/DistanceReview.vue'))
const reviewing=ref(false)
const props=defineProps<{sharedKey?:string}>()
const shared=ref(props.sharedKey||'')
const reconnecting=ref(false)
let connection=0
const three=ref(false)
const StatsPanel=defineAsyncComponent(()=>import('./features/stats/StatsPanel.vue'))
const statsMode=ref(false),statsStarted=ref(false),showResults=ref(true),picked=ref('')
const bounds=ref<number[]>([]),overlays=shallowRef<Feature[]>([])
const emptyRows:Feature[]=[],emptyBounds:number[]=[]
const requestedStats=shallowRef<{kind:StatsRequest['kind'],report:(summary:string)=>void}>()
watch(statsMode,active=>{if(!active)requestedStats.value=undefined})
function returnToChat(){
  statsMode.value=false
  analysisMode.value=true
  routeMode.value=false
  drawer.value=true
  if(innerWidth<900)sidebar.value=false
  nextTick(()=>document.getElementById('analysis-query')?.focus({preventScroll:true}))
}
function askForStats({kind}:StatsRequest,report:(summary:string)=>void){
  requestedStats.value={kind,report}
  showStats()
}
function showStats(id=''){
  if(id&&drawer.value)return
  picked.value=id
  statsStarted.value=true
  statsMode.value=true
  sidebar.value=true
  drawer.value=false
  picking.value=false
  three.value=false
}
function boundsChanged(box:number[],previous:number[]){
  return box.some((v,i)=>Math.abs(v-(previous[i]??Infinity))>1e-9)
}
function receiveBounds(box:number[]){
  if(boundsChanged(box,bounds.value))bounds.value=box
}
const keyError=ref(''),mapWarning=ref('')
let pendingMode=''
const tools=['지오코딩','필지 검색','데이터 추출','스냅 검수']
const icons=[MapPin,Scan,FileDown,Waypoints]
const modes=['예제','기본','위성','하이브리드']

const view=ref<InstanceType<typeof MapView>>()
const tab=ref(0),sub=ref('단건 조회'),mode=ref(shared.value?'하이브리드':'예제'),key=ref(shared.value),draft=ref(''),config=ref(false)
const sidebar=ref(window.innerWidth>=720),drawer=ref(false),busy=ref(false),message=ref(''),warning=ref('')
const features=ref<Feature[]>(shared.value?[]:sample),location=ref<XY>(),mouse=ref<XY>([200000,600000]),zoom=ref(16.65)
const input=ref(!shared.value&&import.meta.env.VITE_DEMO==='true'?'수림동 4-1':''),type=ref('ROAD'),geo=ref<any>(),converted=ref(''),coords=ref('127, 38'),from=ref(4326),to=ref(5186)
const inBatch=computed(()=>tab.value===0&&sub.value==='파일 일괄')
const batchOpened=ref(false),batchKind=ref('ROAD')
watch(inBatch,on=>{
  if(on&&!batchOpened.value){
    batchKind.value=type.value==='PARCEL'?'PARCEL':'ROAD'
    batchOpened.value=true
  }
})
const addressKind=computed({
  get:()=>inBatch.value?batchKind.value:type.value,
  set:value=>{if(inBatch.value)batchKind.value=value;else type.value=value}
})
const district=ref(shared.value?'':'9900010100'),lots=ref(shared.value?'':'4-1~3')
const parcelJob=shallowRef<ParcelSearch>()
const areaCode=ref('')
const fmt=ref('gpkg'),epsg=ref(5186),layer=ref('LP_PA_CBND_BUBUN'),scope=ref('지도 영역'),files=ref<string[]>([]),localFile=ref('')
const snapPanel=ref<InstanceType<typeof SnapPanel>>()
const routeMode=ref(false),routeOpened=ref(false),analysisMode=ref(true)
function applyTheme(cmd:ThemeCommand){
  if(!view.value||!real.value||three.value)throw Error('기본·위성·하이브리드 중 하나를 선택한 뒤 브이월드 2D 지도에서 다시 요청하세요.')
  return view.value.applyTheme(cmd)
}
function revealAnalysis(){
  drawer.value=false
  if(innerWidth<720)sidebar.value=false
}
function drawAnalysis(rows:Feature[]){
  statsMode.value=false
  three.value=false
  features.value=rows
  location.value=undefined
  nextTick(()=>view.value?.fit(rows,16))
}
const brief=ref<any>(),note=ref(''),status=ref('연결 확인 중')
const offline=import.meta.env.VITE_DEMO==='true'
const {choice,pickPlace}=usePlaceChoice()
// 두 지점 분석과 거리표가 같은 공개 도로망을 사용한다.
const roads=createRoadClient()
onBeforeUnmount(()=>roads.dispose())
const chat=ref<InstanceType<typeof SpatialChat>>()
const direct=shallowRef<AbortController>()
function stopDirect(){direct.value?.abort()}
onBeforeUnmount(stopDirect)
const places=ref<PlaceResult[]>([])
const picking=ref(false),parcels=ref<Feature[]>(shared.value?[]:sample),batchResult=shallowRef<Feature[]>([]),layerResult=ref<Feature[]>([])
const exportSet=computed(()=>tab.value===1?parcels.value:tab.value===2?layerResult.value:
  tab.value===0&&sub.value==='파일 일괄'?batchResult.value:[])
// 중간 결과는 지도 미리보기에만 쓴다. 분석·통계·엑셀·추출에는 완전한 선택만 넘긴다.
const incomplete=computed(()=>{
  const job=parcelJob.value
  return !!job?.started&&(!!job.controller||job.results.size<job.ids.length||job.missing>0)
})
const previewing=computed(()=>tab.value===1&&incomplete.value&&!features.value.length)
const previewRows=shallowRef<Feature[]>([])
// 개인 경로는 일반 작업 결과·엑셀·부지 분석 경로와 분리한다.
const privateRoad=shallowRef<Feature[]>()
watch([features,three,statsMode,tab],()=>{privateRoad.value=undefined},{flush:'sync'})
function drawPrivateRoad(rows:Feature[]){
  if(!rows.length){privateRoad.value=undefined;return}
  statsMode.value=false
  three.value=false
  privateRoad.value=rows
  nextTick(()=>{if(privateRoad.value===rows)view.value?.fit(rows,16)})
}
const mapRows=computed(()=>previewing.value&&!statsMode.value?previewRows.value:features.value)
const selected=computed(()=>tab.value===1?parcels.value[0]?.properties?.pnu:undefined)
const real=computed(()=>mode.value!=='예제')
watch(publicQueries,n=>{
  if(n===publicBatchLimit)warning.value='이 탭의 공용 키 일괄 조회 한도에 도달했습니다. 열쇠 버튼에서 개인 키를 설정하세요.'
})
const api=(path:string,body?:unknown)=>request(path,body,key.value===shared.value?'':key.value)
let revision=0
watch([tab,sub,mode,key,district,lots,layer,scope,areaCode],()=>{revision++;message.value=''}, {flush:'sync'})
const batchSources=computed(()=>[
  {name:real.value?'검색한 필지':'예제 필지',features:parcels.value},
  ...(snapPanel.value?.joinSources||[]),
  ...(layerResult.value.length?[{name:'추출한 공간자료',features:layerResult.value}]:[])
])
const analysisSources=computed(()=>[
  ...(batchResult.value.length?[{name:'엑셀 연결 결과',features:batchResult.value}]:[]),
  ...batchSources.value
])
provide(siteInputs,{
  localAI:ref(false),
  layers:()=>analysisSources.value.filter(l=>!l.name.includes('예제')),
  routes:()=>mapRows.value,
  model:()=>chat.value?.siteModel(),
  enable:async()=>{await chat.value?.start()},
  close:()=>chat.value?.close(),
  status:()=>chat.value?.state??'',
  traffic:()=>chat.value?.recentTraffic()
})
function batchMap(){
  return batchResult.value.map(f=>feature(f.geometry))
}
function drawBatch(rows:Feature[]){
  batchResult.value=rows
  if(!inBatch.value)return
  features.value=batchMap()
  location.value=undefined
  if(rows.length)nextTick(()=>view.value?.fit(rows,18))
}
function focusBatch(f:Feature){
  const rows=batchMap().filter(row=>row.geometry!==f.geometry)
  features.value=[...rows,feature(f.geometry,{status:'after'})]
  view.value?.fit([f],20)
  if(innerWidth<720)sidebar.value=false
}
watch([district,lots],clearSearch,{flush:'sync'})
const pauseSearch=()=>stopSearch(parcelJob.value)
watch([tab,key,mode,statsMode,three,config,drawer],pauseSearch,{flush:'sync'})
onBeforeUnmount(pauseSearch)
watch([layer,scope,areaCode,()=>scope.value==='선택 필지'?parcels.value:undefined],()=>{
  layerResult.value=[]
  if(tab.value===2)features.value=[]
},{flush:'sync'})
watch([from,to,coords],()=>{converted.value=''})
function restoreRows(){
  location.value=undefined
  if(tab.value===3){snapPanel.value?.restore();return}
  features.value=inBatch.value?batchMap():exportSet.value
  if(tab.value!==0)return
  if(sub.value==='단건 조회'){
    if(geo.value){
      const p:XY=[geo.value.lon,geo.value.lat]
      location.value=p
      features.value=[feature({type:'Point',coordinates:p},geo.value)]
    }else features.value=real.value?[]:sample
  }
}
watch(sub,()=>{if(tab.value===0)restoreRows()},{flush:'sync'})
function tool(n:number){
  statsMode.value=false
  tab.value=n;sidebar.value=true
  if(n===3)three.value=false
  restoreRows()
  message.value=''
  if(innerWidth<900)drawer.value=false
}
function locateRoad(p:XY){
  location.value=p
  view.value?.fit([feature({type:'Point',coordinates:p})],15)
  if(innerWidth<900)drawer.value=false
}
function requestPosition(){
  drawer.value=false
  if(innerWidth<720)sidebar.value=false
  view.value?.requestPosition()
}
function panel(){drawer.value=!drawer.value;if(drawer.value&&innerWidth<900)sidebar.value=false}
async function run(task:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;message.value=''
  const started=revision
  try{await task()}catch(e){if(started===revision)message.value=e instanceof Error?e.message:'작업을 완료하지 못했습니다.'}
  finally{busy.value=false}
}
function changeMode(m:string){
  if(m!=='예제'&&!key.value){
    pendingMode=m
    keyError.value=''
    config.value=true
    return
  }
  const crossing=(m==='예제')!==(mode.value==='예제')
  mode.value=m
  mapWarning.value=''
  message.value=''
  if(crossing){
    geo.value=undefined;location.value=undefined;brief.value=undefined;places.value=[]
    if(type.value==='PLACE')type.value='ROAD'
    if(offline){
      district.value=m==='예제'?'9900010100':'';lots.value=m==='예제'?'4-1~3':''
      areaCode.value='';parcels.value=m==='예제'?sample:[]
      parcelJob.value=undefined;previewRows.value=[];layerResult.value=[];features.value=parcels.value
      input.value=m==='예제'?'수림동 4-1':''
      if(tab.value===3)nextTick(()=>snapPanel.value?.restore())
      else if(tab.value===0&&sub.value==='파일 일괄')restoreRows()
    }else if(m!=='예제'){
      // 로컬 서버에서도 합성 필지가 실제 검색 결과로 표시되지 않도록 분리한다.
      if(toRaw(features.value)===sample)features.value=[]
      if(toRaw(parcels.value)===sample){parcels.value=[];parcelJob.value=undefined}
    }
  }
  if(m==='예제'&&!crossing)view.value?.home()
}
async function reconnect(){
  if(reconnecting.value||draft.value.trim()||shared.value)return
  const run=++connection
  keyError.value=''
  reconnecting.value=true
  const restored=await publicMapKey(()=>run===connection)
  if(run!==connection)return
  reconnecting.value=false
  if(!restored){keyError.value='공용 키를 불러오지 못했습니다. 잠시 후 다시 시도하거나 개인 키를 적용하세요.';return}
  shared.value=restored
  if(!draft.value.trim()&&!key.value)applyKey()
}
const keyField=ref<HTMLInputElement>()
watch(config,open=>{if(open)nextTick(()=>keyField.value?.focus())})
function closeKey(){
  connection++
  reconnecting.value=false
  config.value=false
  draft.value='';keyError.value='';pendingMode=''
}
function applyKey(){
  const inputKey=draft.value.trim()
  const value=inputKey.toLowerCase()===shared.value.toLowerCase()?shared.value:inputKey
  if(value&&!validKey(value)){keyError.value='인증키 형식을 확인하세요.';return}
  if(key.value===shared.value&&value&&value!==shared.value)warning.value=''
  key.value=value||shared.value
  const target=pendingMode||(!value&&shared.value?'하이브리드':mode.value)
  closeKey()
  changeMode(key.value?target:'예제')
}
function startExample(){
  three.value=false
  changeMode('예제')
}
function show(rows:Feature[],fit=true){
  features.value=rows;location.value=undefined
  if(!rows.length)message.value='검색 결과가 없습니다.'
  if(fit&&rows.length)nextTick(()=>view.value?.fit(rows,17.9))
  if(innerWidth<720)sidebar.value=false
}
function preset(){
  startExample();tool(1);lots.value='4-1~3';district.value='9900010100'
  clearSearch()
  parcels.value=sample;parcelJob.value=createSearch(sample.map(f=>f.properties.pnu),sample)
  fmt.value='gpkg';show(sample)
  if(innerWidth<720)sidebar.value=true
}
function selectLocation(item:any,fit=true){
  geo.value=item
  const p:XY=[item.lon,item.lat]
  show([feature({type:'Point',coordinates:p},item)],fit)
  location.value=p
}
function resetLocation(){
  geo.value=undefined;places.value=[]
  if(tab.value===0&&sub.value==='단건 조회'){location.value=undefined;features.value=[]}
}
watch([input,type],resetLocation,{flush:'sync'})
watch([input,type,tab,sub,mode,key,drawer,sidebar,statsMode],stopDirect,{flush:'sync'})
function openRestored(report:DistanceReport){
  if(!chat.value?.canCompare||busy.value)return
  reviewing.value=false
  run(()=>choosePlace('',true,report))
}
async function choosePlace(text:string,compare:boolean,initial?:DistanceReport){
  const started=revision
  const request=new AbortController()
  direct.value=request
  try{
    const first=initial?{rows:[],page:1,pages:1}:await placePage(key.value,text,1,request.signal)
    const mode=chat.value?.canCompare?(compare?'compare':'optional'):'single'
    const selected=await pickPlace(first,text,'장소 검색',request.signal,mode,initial)
    if(request.signal.aborted||started!==revision)return
    // 패널 전환 감시자가 확정한 검색을 취소하지 않도록 먼저 단건 요청을 마친다.
    direct.value=undefined
    if('points' in selected){
      if(!chat.value?.canCompare)throw Error('진행 중인 공간분석을 마친 뒤 다시 비교하세요.')
      analysisMode.value=true
      routeMode.value=picking.value=false
      drawer.value=true
      if(innerWidth<900)sidebar.value=false
      await nextTick()
      chat.value?.reviewTrip(selected)
      return
    }
    if(input.value.trim()!==selected.term)input.value=selected.term
    places.value=selected.rows
    selectLocation(selected.row)
    sidebar.value=true
  }catch(error){
    if(!request.signal.aborted&&!(error instanceof DOMException&&error.name==='AbortError'))throw error
  }finally{direct.value=undefined}
}
async function locate(p?:XY,compare=false){
  const text=input.value.trim()
  if(!p&&!text)throw Error(type.value==='PLACE'?'장소명을 입력하세요.':'조회할 주소를 입력하세요.')
  const started=revision,kind=type.value
  if(!p&&kind==='PLACE')return choosePlace(text,compare)
  if(!p)resetLocation()
  else places.value=[]
  const item=offline&&real.value?await addressLookup(key.value,kind,text,p):
    p?await api('/reverse',{lon:p[0],lat:p[1]}):await api('/geocode',{address:text,type:kind})
  if(started!==revision||input.value.trim()!==text||type.value!==kind)return
  selectLocation(item,!p)
}
async function clicked(p:XY){
  if(statsMode.value&&!drawer.value&&!picking.value){picked.value='';return}
  if(drawer.value&&(routeMode.value||analysisMode.value))return
  if(tab.value!==0&&!drawer.value&&!picking.value)return
  location.value=p
  if(drawer.value||picking.value){picking.value=false;await briefing(p);return}
  if(mode.value==='예제'&&(offline||!key.value)){
    const [x,y]=xy(p,4326,5186)
    geo.value={address:'예제 지도 선택 지점',lon:p[0],lat:p[1],x,y,source:'합성 지도'}
    tool(0);sub.value='단건 조회';return
  }
  tool(0);sub.value='단건 조회'
  if(offline){
    location.value=p
    const [x,y]=xy(p,4326,5186)
    geo.value={address:'선택한 위치',lon:p[0],lat:p[1],x,y,source:'지도 좌표'}
    features.value=[]
  }
  await locate(p)
}
async function convert(){
  converted.value=''
  const started=revision,source=from.value,destination=to.value,text=coords.value
  const points=text.trim().split(/\r?\n/).map((s,i)=>{
    const parts=s.trim().split(/\s*,\s*|\s+/)
    const p=parts.map(Number)
    if(parts.length!==2||parts.some(v=>!v)||p.some(n=>!Number.isFinite(n)))throw Error((i+1)+'번째 줄에 숫자 두 개를 입력하세요.')
    if(source===4326&&(Math.abs(p[0])>180||Math.abs(p[1])>90))throw Error((i+1)+'번째 줄의 경위도 범위를 확인하세요.')
    return p
  })
  const rows:number[][]=await api('/convert',{points,from:source,to:destination})
  if(started!==revision||text!==coords.value||source!==from.value||destination!==to.value)return
  if(rows.some(row=>row.some(n=>!Number.isFinite(n))))throw Error('변환할 수 없는 좌표입니다.')
  converted.value=rows.map(p=>p.map(n=>n.toFixed(destination===4326?7:3)).join(', ')).join('\n')
  const p=xy(points[0],source,4326)
  location.value=p;view.value?.fit([feature({type:'Point',coordinates:p})])
}
function openParcel(){
  const id=String(geo.value?.pnu||'')
  if(!/^\d{10}[12]\d{8}$/.test(id))return
  tool(1)
  district.value=id.slice(0,10)
  lots.value=lotLabel(id)
  run(()=>search(true))
}
function clearSearch(){
  stopSearch(parcelJob.value)
  parcelJob.value=undefined
  previewRows.value=[]
  parcels.value=[]
  if(tab.value===1){features.value=[];location.value=undefined}
}
async function search(fetch:boolean){
  clearSearch()
  const ids=parseParcels(district.value.trim(),lots.value)
  parcelJob.value=createSearch(ids)
  if(!fetch){message.value='지번을 정규화했습니다. 필지 검색으로 경계를 조회하세요.';return}
  await continueSearch()
}
async function applyCorrections(){
  const job=parcelJob.value
  if(!job||job.controller)return
  const next=correctSearch(job)
  // 지번 목록을 갱신하면 이전 조회가 초기화된다. 검증한 경계만 새 작업에 복원한다.
  lots.value=next.ids.map(lotLabel).join(', ')
  parcelJob.value=next
  previewRows.value=orderedRows(next)
  await continueSearch(true)
}
async function continueSearch(correctionsOnly=false){
  const job=parcelJob.value
  if(!job||job.controller||job.drafts.size)return
  const remaining=requestIds(job,correctionsOnly)
  if(!remaining.length)return
  const token=key.value
  const byPnu=(ids:string[],signal:AbortSignal)=>request('/parcels',
    {district:district.value.trim(),lots:ids.map(lotLabel).join(','),search:true},
    token===shared.value?'':token,signal).then(result=>result.features)
  const reader=offline&&real.value?(id:string,signal:AbortSignal)=>lookupParcel(token,id,signal):
    offline?async(id:string)=>sample.find(f=>f.properties.pnu===id)??null:
    status.value==='로컬'?(id:string,signal:AbortSignal)=>batchReader(byPnu,[id])(id,signal):batchReader(byPnu,remaining)
  features.value=[];location.value=undefined
  await collectParcels(job,reader,offline&&real.value&&token===shared.value,remaining)
  if(job!==parcelJob.value)return
  const rows=orderedRows(job)
  if(!incomplete.value){
    previewRows.value=[]
    parcels.value=rows
    show(rows)
    return
  }
  previewRows.value=rows
  if(tab.value===1&&!statsMode.value&&!drawer.value&&!three.value&&!config.value&&rows.length)
    nextTick(()=>view.value?.fit(rows,17.9))
}
function focusParcel(f:Feature){
  features.value=parcels.value
  location.value=undefined
  three.value=false
  view.value?.fit([f])
  if(innerWidth<720)sidebar.value=false
}
async function dissolve(){
  if(incomplete.value||parcels.value.length<2)return
  const started=revision
  const geometry=await api('/dissolve',{features:parcels.value})
  if(started!==revision)return
  parcelJob.value=undefined;parcels.value=[feature(geometry,{name:'통합 필지'})];show(parcels.value)
}
async function fetchLayer(){
  const started=revision,source=scope.value,name=layer.value,area=areaCode.value.trim()
  layerResult.value=[];features.value=[];location.value=undefined
  if(source==='선택 필지'&&incomplete.value)throw Error('필지 검색에서 모든 지번의 경계를 먼저 확인하세요.')
  if(source==='선택 필지'&&!parcels.value.length)throw Error('먼저 필지를 선택하세요.')
  if(source==='읍면동'&&!/^\d{8}(?:\d{2})?$/.test(area))throw Error('읍면동 코드 8자리 또는 법정동 코드 10자리를 입력하세요.')
  const box=view.value!.bbox()
  const geometry=source==='선택 필지'?(parcels.value.length===1?parcels.value[0].geometry:await api('/dissolve',{features:parcels.value})):undefined
  if(started!==revision)return
  let result:Feature[]
  if(offline){
    if(!real.value)throw Error('실제 지도에서 레이어를 조회하세요.')
    let selection=geometry
    if(source==='읍면동'){
      const [region]=await dataLookup(key.value,'LT_C_ADEMD_INFO',{attrFilter:'emd_cd:=:'+area.slice(0,8)},1)
      if(started!==revision)return
      if(!region)throw Error('해당 읍면동이 없습니다.')
      selection=region.geometry
    }
    const geomFilter=selection?polygonFilter(selection):'BOX('+box.map(n=>n.toFixed(7)).join(',')+')'
    result=await dataLookup(key.value,name,{geomFilter})
  }else result=await api('/layer',{layer:name,...(source==='지도 영역'?{bbox:box}:source==='읍면동'?{district:area}:{geometry})})
  if(started!==revision)return
  const moved=boundsChanged(view.value!.bbox(),box)
  if(source==='지도 영역'&&moved){
    message.value='조회 중 지도 범위가 변경되었습니다. 현재 화면에서 다시 조회하세요.'
    return
  }
  if(!result.length){
    message.value=layers[name]+' 조회 결과가 없습니다. 해당 지역에 자료가 없을 수 있습니다. 범위를 좁히거나 다른 지역을 선택하세요.'
    return
  }
  layerResult.value=result
  show(result,source!=='지도 영역'&&!moved)
  if(offline&&result.length===1000)message.value='최대 1,000건을 표시합니다. 더 작은 영역을 선택해 주세요.'
}
async function download(){
  const started=revision,format=fmt.value,crs=epsg.value,rows=exportSet.value
  const blob=await api('/export',{features:rows,format,epsg:crs})
  if(started!==revision||rows!==exportSet.value||format!==fmt.value||crs!==epsg.value)return
  const link=document.createElement('a');link.href=URL.createObjectURL(blob)
  link.download='result.'+(format==='shp'?'zip':format);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
function snapDemo(){
  startExample();tool(3);snapPanel.value?.demo()
}
function updateStatus(p:XY,z:number){mouse.value=p;zoom.value=z}
function openTable(){
  three.value=false
  drawer.value=false
  if(innerWidth<720)sidebar.value=false
}
function fitSheet(rows:Feature[],reveal=false){
  if(tab.value!==3||statsMode.value||!rows.length)return
  three.value=false
  if(reveal&&innerWidth<720)sidebar.value=false
  nextTick(()=>view.value?.fit(rows,21))
}
function drawSnap(rows:Feature[],zoom?:Feature){
  if(tab.value!==3)return
  location.value=undefined
  features.value=rows
  if(rows.length)nextTick(()=>view.value?.fit(zoom?[zoom]:rows,zoom?22:20))
}
async function briefing(p:XY=center){
  routeMode.value=false
  analysisMode.value=false
  drawer.value=true;if(innerWidth<900)sidebar.value=false
  location.value=p;note.value=''
  const evidence={lon:p[0],lat:p[1],zoom:zoom.value,selected_pnu:selected.value||null,bbox:view.value?.bbox(),demo:mode.value==='예제'}
  const start=performance.now()
  brief.value={evidence,tool:'지도 선택',text:'선택 지점의 좌표와 필지 정보를 확인했습니다. 토지 이용이나 소유권은 이 정보로 판단할 수 없습니다.',ms:0}
  const pending=brief.value
  try{
    const result=await api('/brief',evidence)
    if(brief.value!==pending)return
    brief.value=result
  }catch{
    if(brief.value!==pending)return
    brief.value.tool='지도 선택 (AI 미연결)'
  }
  brief.value.ms=Math.round(performance.now()-start)
}
async function save(kind:string,record?:unknown){
  await api('/'+kind,kind==='feedback'?{message:note.value,tool:brief.value.tool}:record)
  message.value='저장했습니다.'
}
onMounted(async()=>{
  // 사용법에서 넘어온 경우에만 작업 패널을 연다. 주소나 파일은 URL로 받지 않는다.
  if(['#3d','#street','#flood'].includes(window.location.hash)){sidebar.value=false;three.value=true;features.value=[]}
  if(window.location.hash==='#stats')showStats()
  if(window.location.hash==='#chat')panel()
  const requested=['#geocoding','#parcels','#extract','#snap'].indexOf(window.location.hash)
  if(requested>=0)tool(requested)
  if(window.location.hash==='#batch'){tool(0);sub.value='파일 일괄'}
  if(window.location.hash==='#coordinates'){tool(0);sub.value='좌표 변환'}
  try{
    const health=await api('/health')
    status.value=offline?'공개 예제':health.profile==='local'?'로컬':'웹'
    if(status.value==='로컬'){
      try{files.value=await api('/files')}catch{}
      if(health.sidecar===false)warning.value='로컬 지오코더 미연결. 주소 검색 시 브이월드를 사용합니다.'
    }
  }catch{status.value='API 미연결'}
})
</script>
<template>
<WorkbenchHeader @preset="preset" @snap="snapDemo" @brief="run(()=>briefing(view?.focus()))"
  @settings="config?closeKey():config=true" @panel="panel"/>
<main aria-label="공간정보 작업실" :aria-busy="busy" :class="{expanded:sidebar,statistics:statsMode}">
  <section v-show="sidebar" class="side">
    <StatsPanel v-if="statsStarted" @chat="returnToChat" :requested="requestedStats" v-show="statsMode" :box="statsMode?bounds:emptyBounds" :rows="features" :three="three"
      :token="real?key:''" :picked="picked" @close="statsMode=false" @hide="sidebar=false" @flat="three=false"
      @wider="view?.wider()" @fit="rows=>view?.fit(rows,16)" @draw="rows=>overlays=rows"
      @results="visible=>showResults=visible" @clear="picked=''"/>
    <div v-show="!statsMode" class="tabs" role="group" aria-label="공간정보 도구">
      <button v-for="(t,i) in tools" :key="t" :class="{active:tab===i}" :aria-pressed="tab===i" @click="tool(i)"><component :is="icons[i]"/>{{t}}</button>
    </div>
    <div v-show="!statsMode" class="scroll">
      <p class="demo-note" v-if="tab!==3&&offline&&mode==='예제'">공개 예제는 수림동 4-1부터 4-3까지 지원합니다. <a href="https://github.com/jsb3182/geo-workbench-desktop/releases/latest" target="_blank" rel="noopener">데스크톱 다운로드</a></p>
      <p class="demo-note" v-else-if="tab!==3&&offline">{{tab===1?'필지 검색은 입력한 지번을 브이월드에서 조회합니다.':tab===2?'조회 범위를 브이월드로 보내 최대 1,000건을 가져옵니다.':sub==='파일 일괄'?'필지 연결은 브라우저에서 처리합니다. 원본 파일은 전송하지 않습니다.':sub==='좌표 변환'?'입력한 좌표는 브라우저에서 변환합니다.':'검색어와 클릭한 위치는 브이월드로 직접 전송합니다.'}}</p>
      <template v-if="tab===0">
        <h1>주소와 좌표 찾기</h1>
        <div class="segment"><button v-for="s in ['단건 조회','파일 일괄','좌표 변환']" :class="{active:sub===s}" @click="sub=s;if(type==='PLACE')type='ROAD'">{{s}}</button></div>
        <template v-if="sub==='좌표 변환'">
          <div class="row"><label v-for="label in ['입력','출력']">{{label}} 좌표계<select :value="label==='입력'?from:to" @change="label==='입력'?from=+($event.target as HTMLSelectElement).value:to=+($event.target as HTMLSelectElement).value"><option v-for="n in [4326,5186,3857]" :value="n">EPSG:{{n}}</option></select></label></div>
          <label>좌표 쌍 (한 줄에 한 쌍)<textarea v-model="coords"/></label>
          <button class="primary" @click="run(convert)">변환 실행</button>
          <output v-if="converted">{{converted}}</output>
        </template>
        <template v-else>
          <div class="radios"><label><input type="radio" v-model="addressKind" value="ROAD">도로명주소</label><label><input type="radio" v-model="addressKind" value="PARCEL">지번주소</label><label v-if="real&&sub==='단건 조회'"><input type="radio" v-model="addressKind" value="PLACE">장소명</label></div>
          <template v-if="sub==='단건 조회'">
            <form class="address-query" @submit.prevent="run(()=>locate())"><input :aria-label="type==='PLACE'?'장소':'주소'" v-model="input" :placeholder="type==='PLACE'?'예) 서울시청':offline&&!real?'수림동 4-1':'조회할 주소를 입력하세요'"><button class="primary"><Search/>{{type==='PLACE'?'장소 검색':'주소 검색'}}</button></form>
            <div class="place-tools">
              <button v-if="real&&type==='PLACE'" :disabled="busy||!chat?.canCompare" @click="run(()=>locate(undefined,true))"><Waypoints/>장소 비교</button>
              <button type="button" :disabled="busy" @click="reviewing=true"><FileSpreadsheet aria-hidden="true"/>거리표 엑셀 검수</button>
            </div>
            <button v-if="direct&&!choice" @click="stopDirect">장소 검색 취소</button>
            <div v-if="places.length" class="places">
              <button v-for="(item,i) in places" :key="i" :aria-pressed="item===geo" @click="selectLocation(item)">{{item.address}}<small>{{item.road||item.parcel}}</small></button>
            </div>
            <p class="hint"><Locate/>지도를 클릭하면 해당 위치를 조회합니다.</p>
            <div v-if="geo" class="result"><h2>{{geo.address}}</h2>
              <p v-if="geo.road&&geo.road!==geo.address">{{geo.road}}</p><p v-if="geo.parcel&&geo.parcel!==geo.address">{{geo.parcel}}</p>
              <dl><dt>경도</dt><dd>{{geo.lon.toFixed(7)}}</dd><dt>위도</dt><dd>{{geo.lat.toFixed(7)}}</dd><dt>중부원점 X</dt><dd>{{geo.x.toFixed(2)}}</dd><dt>중부원점 Y</dt><dd>{{geo.y.toFixed(2)}}</dd>
              <template v-if="geo.legalCode"><dt>법정동</dt><dd>{{geo.legalCode}}</dd></template><template v-if="geo.adminCode"><dt>행정동</dt><dd>{{geo.adminCode}}</dd></template></dl>
              <p>{{geo.source}}</p>
              <button v-if="real&&geo.pnu" @click="openParcel" :disabled="busy"><Scan/>이 필지 조회</button>
            </div>
            <div v-else-if="mode!=='예제'" class="example">
              <h2>{{three?'3D 지형과 건물':'브이월드 지도'}}</h2>
              <p>{{three?'기울기와 회전 도구로 건물과 지형을 살펴보세요.':'하이브리드는 위성 영상에 도로와 지명을 겹쳐 보여줍니다.'}}</p>
              <button @click="view?.home()">서울시청으로 이동<ChevronRight/></button>
            </div>
            <div v-else class="example"><h2>예제 지도</h2><p>수림동의 가상 필지 3개를 표시했습니다. 실제 주소와 경계를 나타내지 않습니다.</p>
            <button @click="preset">선택 필지 보기<ChevronRight/></button></div>
            <template v-if="files.length"><label>로컬 공간 파일<select v-model="localFile"><option v-for="f in files">{{f}}</option></select></label>
            <button @click="run(async()=>show(await api('/files',{file:localFile})))"><FolderOpen/>불러오기</button></template>
          </template>

        </template>
      </template>
      <BatchPanel v-if="batchOpened" v-show="inBatch" :active="inBatch&&!statsMode" :real="real" :kind="batchKind" :token="key"
        :shared="!!shared&&key===shared" :district="district" :sources="batchSources" @settings="config=true" @draw="drawBatch" @focus="focusBatch"
        @snap="tool(3)" @parcels="tool(1)"/>
      <template v-if="tab===1">
        <h1>다중 필지 검색</h1>
        <p v-if="real" class="hint">서울시청 예시로 법정동 코드 1114010300, 지번 31을 입력하세요.</p>
        <label>법정동 코드<input v-model="district" inputmode="numeric" placeholder="예) 1114010300" maxlength="10"></label>
        <label>지번 목록<textarea v-model="lots" placeholder="4-1~30, -35~76, 산1-6"/></label>
        <div v-if="!incomplete" class="row">
          <button :disabled="busy" @click="run(()=>search(false))">PNU 변환</button>
          <button class="primary" :disabled="busy" @click="run(()=>search(true))"><Search/>필지 검색</button>
        </div>
        <h2 v-if="!incomplete">{{parcels.length}}개 필지 선택</h2>
        <ParcelProgress v-if="parcelJob" :job="parcelJob" :busy="busy" :incomplete="incomplete"
          @stop="pauseSearch" @resume="run(continueSearch)" @correct="run(applyCorrections)"
          @retry="run(()=>continueSearch(true))" @reset="clearSearch" @focus="focusParcel" @settings="config=true"/>
        <button v-if="parcels[1]" @click="run(dissolve)"><Combine/>경계 합치기</button>
      </template>
      <template v-if="tab===2">
        <h1>브이월드 데이터 추출</h1>
        <p v-if="real&&!three" class="hint">지도를 움직이며 경계를 보려면 지도에서 지적도·주제도를 켜세요.</p>
        <label>레이어<select aria-label="레이어" v-model="layer"><option v-for="(n,k) in layers" :value="k">{{n}}</option></select></label>
        <label>범위<select v-model="scope"><option>지도 영역</option><option>읍면동</option><option>선택 필지</option></select></label>
        <label v-if="scope==='읍면동'">읍면동 코드<input v-model="areaCode" inputmode="numeric"></label>
        <button class="primary" @click="run(fetchLayer)">레이어 조회</button>
        <p>조회 결과 {{layerResult.length}}건</p>
      </template>
      <SnapPanel ref="snapPanel" :active="tab===3&&!three&&!statsMode" @open-table="openTable" v-show="tab===3" :local="status==='로컬'" :offline="offline" @draw="drawSnap" @fit="fitSheet" @save="record=>run(()=>save('reviews',record))"/>
      <div class="export" v-if="exportSet.length">
        <h2>파일 내보내기</h2>
        <div class="row"><select v-model="fmt" aria-label="파일 형식"><option value="gpkg">GeoPackage</option><option v-if="!offline" value="shp">SHP.zip</option><option value="csv">CSV</option></select>
        <select v-model="epsg" aria-label="출력 좌표계"><option v-for="n in [5186,4326]" :value="n">EPSG:{{n}}</option></select></div>
        <button class="primary" @click="run(download)"><Download/>다운로드</button>
      </div>
    </div>
    <div id="parcel-notices"></div>
    <div v-show="!statsMode" class="connection"><Layers3/>{{offline&&mode!=='예제'?'브이월드 · '+(three?'3D':'2D'):status}}<span>{{tab===3&&!three&&snapPanel?.display.length?snapPanel.display.reduce((n,s)=>n+(s.shown&&s.transparency<100?s.rows.length:0),0):(privateRoad??mapRows).length}}개 객체</span></div>
  </section>
  <article>
    <MapView ref="view" @pick-face="id=>snapPanel?.pickFace(id)" :features="!statsMode||showResults||three?(privateRoad??mapRows):emptyRows" :sheets="tab===3&&!three&&!statsMode?snapPanel?.display:undefined" :statistics="statsMode?overlays:emptyRows" @extent="receiveBounds" @identify="id=>statsMode&&showStats(id)" :mode="mode" :three="three" @flat="three=false" :token="key" :location="location" @click="p=>run(()=>clicked(p))" @status="updateStatus" @error="s=>mapWarning=s"/>
    <button class="toggle" aria-label="작업 패널 열기 또는 닫기" @click="sidebar=!sidebar"><PanelLeft/></button>
    <button class="stats-toggle" :aria-pressed="statsMode&&sidebar" aria-label="통계지도" title="통계지도와 레이어" @click="statsMode&&sidebar?statsMode=false:showStats()"><Layers3/><span>통계지도</span></button>
    <div class="map-toolbar">
      <div class="switch dimension" role="group" aria-label="지도 차원">
        <button :class="{active:!three}" :aria-pressed="!three" @click="three=false">2D</button>
        <button :class="{active:three}" :aria-pressed="three" @click="three=true">3D</button>
        <button title="브이월드 없이 3D 거리 및 침수 실험 열기" @click="view?.national()">전국 지형</button>
      </div>
      <div class="switch" role="group" aria-label="배경지도"><button v-for="m in modes" @click="changeMode(m)" :aria-pressed="m===mode" :class="{active:m===mode}">{{m}}</button></div>
    </div>
    <div v-if="mode==='예제'" class="legend">{{three?'합성 3D':'가상 지도'}} <span>실제 지적 정보와 다릅니다</span></div>
  </article>
  <aside v-show="drawer">
    <div class="heading"><h1>{{analysisMode?'AI 공간분석':routeMode?'내 도로망 분석':'AI 위치 브리핑'}}</h1><button aria-label="닫기" @click="panel"><X/></button></div>
    <div class="segment" style="margin-top:16px">
      <button :class="{active:analysisMode}" :aria-pressed="analysisMode" @click="analysisMode=true;routeMode=false;picking=false">공간분석</button>
      <button :class="{active:!analysisMode&&!routeMode}" :aria-pressed="!analysisMode&&!routeMode" @click="analysisMode=false;routeMode=false">위치 브리핑</button>
      <button :class="{active:routeMode}" :aria-pressed="routeMode" @click="analysisMode=false;routeMode=true;routeOpened=true;picking=false">최단거리 챗봇</button>
    </div>
    <SpatialChat ref="chat" :roads="roads" :pick-place="pickPlace" v-show="analysisMode" :active="drawer&&analysisMode" :box="three?[]:bounds" :sources="analysisSources" :focus="()=>view?.focus()" :features="features" :parcel-incomplete="previewing" :token="key" @draw="drawAnalysis" @private-route="drawPrivateRoad" @stats="askForStats" :apply-theme="applyTheme" @terrain="mode=>view?.national(false,mode)" @reveal="revealAnalysis" @locate="requestPosition"/>
    <button v-if="analysisMode" type="button" @click="reviewing=true"><FileSpreadsheet aria-hidden="true"/>거리표 엑셀 검수</button>
    <p v-if="routeMode" class="hint">파일과 로컬 모델용입니다. 설치 없이 장소로 경로를 찾으려면 <button @click="analysisMode=true;routeMode=false">공간분석 열기</button></p>
    <RoadContext v-if="routeOpened" v-show="routeMode" :focus="()=>view?.focus()" @locate="locateRoad"/>
    <RouteChat v-if="routeOpened" v-show="routeMode"/>
    <template v-if="!analysisMode&&!routeMode&&drawer">
    <p>지도에서 분석할 위치를 선택하세요.</p><button @click="drawer=false;picking=true"><Locate/>위치 선택</button>
    <template v-if="brief">
      <h2>위치 요약</h2><p class="response">{{brief.text}}</p>
      <p>{{brief.tool}} / {{brief.ms}} ms</p>
      <details><summary>근거 JSON</summary><pre>{{JSON.stringify(brief.evidence,null,2)}}</pre></details>
      <label>검토 의견<textarea v-model="note" placeholder="틀린 내용과 수정할 근거를 적어주세요."/></label>
      <button :disabled="!note.trim()" @click="run(()=>save('feedback'))"><Flag/>오답 신고</button>
    </template>
    </template>
  </aside>
  <div class="settings" v-if="config" @keydown.esc.stop="closeKey">
    <div class="heading"><h2>브이월드 인증키</h2><button aria-label="설정 닫기" @click="closeKey"><X/></button></div>
    <input type="password" ref="keyField" v-model="draft" aria-label="인증키" placeholder="개인 인증키" autocomplete="off" @keyup.enter="applyKey">
    <button v-if="!shared&&publicHost()" :disabled="reconnecting||!!draft.trim()" @click="reconnect">{{reconnecting?'연결 중…':'공용 키 다시 연결'}}</button>
    <p role="alert" v-if="keyError">{{keyError}}</p>
    <div v-if="shared" class="key-usage" role="group" aria-label="공용 키 사용 내역">
      <strong>이 탭의 일괄 조회 잔여 {{publicRemaining}}회 / {{publicBatchLimit}}회</strong>
      <progress :value="publicRemaining" :max="publicBatchLimit" aria-label="일괄 조회 잔여 횟수"/>
      <span>주소 {{publicUsage.address}}회</span><span>장소 {{publicUsage.search}}회</span>
      <span>공간자료 {{publicUsage.data}}회</span><span>건물 WFS {{publicUsage.wfs}}회</span>
      <small>총 {{publicQueries.toLocaleString('ko-KR')}}회 요청 · 배경지도와 주제도 표시 제외. 브이월드 계정의 잔여량은 별도로 확인하세요.</small>
    </div>
    <p>{{shared?'비워 두고 적용하면 등록된 공용 키를 사용합니다.':''}} 개인 키는 탭을 새로고침하면 지워집니다.</p>
    <button class="primary" @click="applyKey">적용</button>
  </div>
  <Teleport defer to="#parcel-notices" :disabled="tab!==1||!sidebar||statsMode">
    <div v-if="!parcelJob?.controller&&(message||busy||warning||mapWarning)" role="status" class="notice" :data-map-warning="!!mapWarning">
      {{busy?'처리 중…':message||warning||mapWarning}}
      <button v-if="!busy" @click="message='';warning='';mapWarning=''" aria-label="알림 닫기"><X/></button>
    </div>
  </Teleport>
</main>
<DistanceReview v-if="reviewing" :roads="roads" :token="key" :blocked="busy||!chat?.canCompare" @restore="openRestored" @close="reviewing=false"/>
<PlacePicker v-if="choice" :initial="choice.initial" :roads="roads" :token="key" :first="choice.first" :allow-trip="choice.allowTrip" :query="choice.query" :purpose="choice.purpose"
  @choose="choice.choose" @cancel="choice.cancel"/>
<StatusBar :mouse="mouse" :zoom="zoom" :mode="mode" :osm="features.some(f=>f.properties?.osm)"/>
</template>
