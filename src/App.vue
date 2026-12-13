<script setup lang="ts">
import {computed,onMounted,ref,nextTick,watch,defineAsyncComponent,shallowRef} from 'vue'
import {Layers3,MapPin,Scan,PanelsTopLeft,FileDown,ScanLine,Waypoints,KeyRound,Search,Download,ChevronRight,PanelLeft,PanelRight,Flag,Locate,Combine,X,MapPinned,FolderOpen,BookOpen} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import SnapPanel from './SnapPanel.vue'
import SpatialChat from './SpatialChat.vue'
import RoadContext from './RoadContext.vue'
import RouteChat from './RouteChat.vue'
import MapView from './MapView.vue'
import {xy,sample,center,feature,type XY} from './geo'
import {request} from './api'
import {parseParcels} from './parcels'
import {publicQueries,validKey,addressLookup,placeLookup,dataLookup,polygonFilter} from './vworld'
const props=defineProps<{sharedKey?:string}>()
const shared=props.sharedKey||''
const three=ref(false)
const StatsPanel=defineAsyncComponent(()=>import('./StatsPanel.vue'))
const statsMode=ref(false),statsStarted=ref(false),showResults=ref(true),picked=ref('')
const bounds=ref<number[]>([]),overlays=shallowRef<Feature[]>([])
const emptyRows:Feature[]=[]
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
function receiveBounds(box:number[]){
  if(box.some((v,i)=>Math.abs(v-(bounds.value[i]??Infinity))>1e-9))bounds.value=box
}
const keyError=ref(''),mapWarning=ref('')
let pendingMode=''
const tools=['지오코딩','필지 검색','데이터 추출','스냅 검수']
const icons=[MapPin,Scan,FileDown,Waypoints]
const modes=['예제','기본','위성','하이브리드']
const layers:Record<string,string>={LP_PA_CBND_BUBUN:'연속지적도',LT_C_UQ111:'도시지역',LT_C_UQ112:'관리지역',LT_C_UQ113:'농림지역',LT_C_UQ114:'자연환경보전지역',LT_C_UD801:'지구단위계획',LT_C_SPBD:'건물',LT_C_ADSIDO_INFO:'시도',LT_C_ADSIGG_INFO:'시군구',LT_C_ADEMD_INFO:'읍면동'}
const view=ref<InstanceType<typeof MapView>>()
const tab=ref(0),sub=ref('단건 조회'),mode=ref(shared?'하이브리드':'예제'),key=ref(shared),draft=ref(''),config=ref(false)
const sidebar=ref(window.innerWidth>=720),drawer=ref(false),busy=ref(false),message=ref(''),warning=ref('')
const features=ref<Feature[]>(shared?[]:sample),location=ref<XY>(),mouse=ref<XY>([200000,600000]),zoom=ref(16.65)
const input=ref(!shared&&import.meta.env.VITE_DEMO==='true'?'수림동 4-1':''),type=ref('ROAD'),geo=ref<any>(),converted=ref(''),coords=ref('127, 38'),from=ref(4326),to=ref(5186)
const progress=ref(0),batch=ref<any[]>([]),column=ref(''),failed=ref<any[]>([])
const district=ref(shared?'':'9900010100'),lots=ref(shared?'':'4-1~3'),pnu=ref<string[]>([])
const areaCode=ref('')
const fmt=ref('gpkg'),epsg=ref(5186),layer=ref('LP_PA_CBND_BUBUN'),scope=ref('지도 영역'),files=ref<string[]>([]),localFile=ref('')
const snapPanel=ref<InstanceType<typeof SnapPanel>>()
const routeMode=ref(false),routeOpened=ref(false),analysisMode=ref(true)
function drawAnalysis(rows:Feature[]){
  three.value=false
  features.value=rows
  location.value=undefined
  nextTick(()=>view.value?.fit(rows,16))
}
const brief=ref<any>(),note=ref(''),status=ref('연결 확인 중')
const offline=import.meta.env.VITE_DEMO==='true'
const places=ref<Awaited<ReturnType<typeof placeLookup>>>([])
const picking=ref(false),parcels=ref<Feature[]>(shared?[]:sample),batchResult=ref<Feature[]>([]),layerResult=ref<Feature[]>([])
const exportSet=computed(()=>tab.value===1?parcels.value:tab.value===2?layerResult.value:
  tab.value===0&&sub.value==='파일 일괄'?batchResult.value:[])
const parcelRows=(id:string)=>parcels.value.filter(f=>f.properties?.pnu===id)
const selected=computed(()=>tab.value===1?parcels.value[0]?.properties?.pnu:undefined)
const real=computed(()=>mode.value!=='예제')
watch(publicQueries,n=>{
  if(n===20)warning.value='이 탭에서 공용 키로 20회 조회했습니다. 대량 조회는 열쇠 버튼에서 개인 키를 설정하세요.'
})
const api=(path:string,body?:unknown)=>request(path,body,key.value===shared?'':key.value)
let revision=0
watch([tab,sub,mode,key,district,lots,layer,scope,areaCode],()=>{revision++;message.value=''}, {flush:'sync'})
function resetBatch(){
  batchResult.value=[];progress.value=0;failed.value=[]
  if(tab.value===0&&sub.value==='파일 일괄')features.value=[]
}
watch([type,column],resetBatch,{flush:'sync'})
watch([district,lots],()=>{
  parcels.value=[];pnu.value=[]
  if(tab.value===1)features.value=[]
},{flush:'sync'})
watch([layer,scope,areaCode,()=>scope.value==='선택 필지'?parcels.value:undefined],()=>{
  layerResult.value=[]
  if(tab.value===2)features.value=[]
},{flush:'sync'})
watch([from,to,coords],()=>{converted.value=''})
function restoreRows(){
  location.value=undefined
  if(tab.value===3){snapPanel.value?.restore();return}
  features.value=exportSet.value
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
      pnu.value=[];layerResult.value=[];features.value=parcels.value
      input.value=m==='예제'?'수림동 4-1':''
      if(tab.value===3)nextTick(()=>snapPanel.value?.restore())
      else if(tab.value===0&&sub.value==='파일 일괄')restoreRows()
    }
  }
  if(m==='예제'&&!crossing)view.value?.home()
}
function closeKey(){
  config.value=false
  draft.value='';keyError.value='';pendingMode=''
}
function applyKey(){
  const value=draft.value.trim()
  if(value&&!validKey(value)){keyError.value='인증키 형식을 확인하세요.';return}
  if(key.value===shared&&value&&value!==shared)warning.value=''
  key.value=value||shared
  const target=pendingMode||(!value&&shared?'하이브리드':mode.value)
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
  parcels.value=sample;pnu.value=sample.map(f=>String(f.properties.pnu));fmt.value='gpkg';show(sample)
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
async function locate(p?:XY){
  const text=input.value.trim()
  if(!p&&!text)throw Error(type.value==='PLACE'?'장소명을 입력하세요.':'조회할 주소를 입력하세요.')
  if(!p)resetLocation()
  else places.value=[]
  const started=revision,kind=type.value
  if(!p&&kind==='PLACE'){
    const matches=await placeLookup(key.value,text)
    if(started!==revision||input.value.trim()!==text||type.value!==kind)return
    places.value=matches
    selectLocation(matches[0])
    sidebar.value=true
    return
  }
  const item=offline&&real.value?await addressLookup(key.value,kind,text,p):
    p?await api('/reverse',{lon:p[0],lat:p[1]}):await api('/geocode',{address:text,type:kind})
  if(started!==revision||input.value.trim()!==text||type.value!==kind)return
  selectLocation(item,!p)
}
async function clicked(p:XY){
  if(statsMode.value&&!drawer.value&&!picking.value){picked.value='';return}
  if(drawer.value&&(routeMode.value||analysisMode.value))return
  if(tab.value===3&&!drawer.value&&!picking.value)return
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
function upload(e:Event){
  const file=(e.target as HTMLInputElement).files?.[0];if(!file)return
  run(async()=>{
    resetBatch();batch.value=[];column.value=''
    const data=new FormData();data.append('file',file)
    batch.value=await api('/batch/read',data);column.value=Object.keys(batch.value[0]||{})[0]||''
  })
}
function runBatch(){
  if(busy.value)return
  if(offline&&real.value)startExample()
  run(geocodeAll)
}
async function geocodeAll(){
  const started=revision,result:Feature[]=[],field=column.value,kind=type.value
  resetBatch()
  for(let i=0;i<batch.value.length;i+=100){
    const set=await api('/batch',{rows:batch.value.slice(i,i+100),column:field,type:kind})
    if(started!==revision||column.value!==field||kind!==type.value){resetBatch();return}
    for(const f of set)if(f.geometry)result.push(f);else failed.value.push(f.properties)
    progress.value+=set.length
  }
  batchResult.value=result
  show(result)
}
function openParcel(){
  const id=String(geo.value?.pnu||'')
  if(!/^\d{10}[12]\d{8}$/.test(id))return
  tool(1)
  district.value=id.slice(0,10)
  const suffix=Number(id.slice(15))
  lots.value=(id[10]==='2'?'산':'')+Number(id.slice(11,15))+(suffix?'-'+suffix:'')
  run(()=>search(true))
}
async function search(fetch:boolean){
  const started=revision
  pnu.value=[];parcels.value=[];features.value=[]
  const ids=parseParcels(district.value.trim(),lots.value)
  pnu.value=ids
  if(!fetch){message.value='지번을 정규화했습니다. 필지 검색으로 경계를 조회하세요.';return}
  let result:Feature[]=[]
  if(offline&&real.value){
    for(const [i,id] of ids.entries()){
      if(started!==revision)return
      if(i&&key.value===shared){
        await new Promise(resolve=>setTimeout(resolve,200))
        if(started!==revision)return
      }
      const rows=await dataLookup(key.value,'LP_PA_CBND_BUBUN',{attrFilter:'pnu:=:'+id},1)
      for(const row of rows){
        if(String(row.properties?.pnu??row.properties?.PNU)!==id)throw Error('지번과 조회된 경계가 일치하지 않습니다.')
        result.push({...row,properties:{...row.properties,pnu:id}})
      }
    }
  }else if(offline)result=sample.filter(f=>ids.includes(f.properties.pnu))
  else result=(await api('/parcels',{district:district.value.trim(),lots:lots.value,search:true})).features
  if(started!==revision)return
  parcels.value=result;show(result)
  if(ids.length>result.length)message.value=ids.length+'건 중 '+result.length+'건의 필지 경계를 찾았습니다.'
}
async function dissolve(){
  const started=revision
  const geometry=await api('/dissolve',{features:parcels.value})
  if(started!==revision)return
  pnu.value=[];parcels.value=[feature(geometry,{name:'통합 필지'})];show(parcels.value)
}
async function fetchLayer(){
  const started=revision,source=scope.value,name=layer.value,area=areaCode.value.trim()
  layerResult.value=[];features.value=[]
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
  layerResult.value=result;show(result)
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
  if(window.location.hash==='#stats')showStats()
  if(window.location.hash==='#chat')panel()
  const requested=['#geocoding','#parcels','#extract','#snap'].indexOf(window.location.hash)
  if(requested>=0)tool(requested)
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
<header>
  <strong class="brand"><Layers3/>geo-workbench</strong>
  <nav aria-label="예제">
    <button @click="preset"><PanelsTopLeft/>필지 추출 예제</button>
    <button @click="snapDemo"><ScanLine/>경계 검수 예제</button>
    <button @click="run(()=>briefing(view?.focus()))"><MapPinned/>위치 브리핑 예제</button>
  </nav>
  <div class="spacer"></div>
  <button class="help-button" popovertarget="guides" aria-label="GIS 사용법" title="GIS 사용법"><BookOpen/><span>GIS 사용법</span></button>
  <nav id="guides" popover="auto" aria-label="GIS 사용법">
    <strong>GIS 사용법</strong>
    <small>작업을 유지하고 새 탭에서 엽니다.</small>
    <a href="./guides/chat/" target="_blank" rel="noopener">AI 챗봇<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/creator/" target="_blank" rel="noopener">제작자 소개<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/about/" target="_blank" rel="noopener">제작자와 출처<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/geocoding/" target="_blank" rel="noopener">주소 지오코딩<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/coordinates/" target="_blank" rel="noopener">좌표 변환<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/gis-data/" target="_blank" rel="noopener">GIS 데이터 추출<ChevronRight aria-hidden="true"/></a>
    <a href="./guides/spatial-analysis/" target="_blank" rel="noopener">공간분석<ChevronRight aria-hidden="true"/></a>
  </nav>
  <button class="key" title="브이월드 키 설정" aria-label="브이월드 키 설정" @click="config?closeKey():config=true"><KeyRound/></button>
  <button class="brief" aria-label="AI 브리핑 / 공간분석 챗봇" @click="panel"><PanelRight/>AI 브리핑<span class="route-title"> / 공간분석 챗봇</span></button>
</header>
<main :aria-busy="busy" :class="{expanded:sidebar,statistics:statsMode}">
  <section v-show="sidebar" class="side">
    <StatsPanel v-if="statsStarted" v-show="statsMode" :box="bounds" :rows="features" :three="three"
      :token="real?key:''" :picked="picked" @close="statsMode=false" @hide="sidebar=false" @flat="three=false"
      @wider="view?.wider()" @fit="rows=>view?.fit(rows,16)" @draw="rows=>overlays=rows"
      @results="visible=>showResults=visible" @clear="picked=''"/>
    <div v-show="!statsMode" class="tabs">
      <button v-for="(t,i) in tools" :key="t" :class="{active:tab===i}" @click="tool(i)"><component :is="icons[i]"/>{{t}}</button>
    </div>
    <div v-show="!statsMode" class="scroll">
      <p class="demo-note" v-if="tab!==3&&offline&&mode==='예제'">공개 예제는 수림동 4-1부터 4-3까지 지원합니다. <a href="https://github.com/jsb3182/geo-workbench-desktop/releases/latest" target="_blank" rel="noopener">데스크톱 다운로드</a></p>
      <p class="demo-note" v-else-if="tab!==3&&offline">{{tab===1?'필지 검색은 입력한 지번을 브이월드에서 조회합니다.':tab===2?'조회 범위를 브이월드로 보내 최대 1,000건을 가져옵니다.':sub==='파일 일괄'?'파일은 예제 주소만 이 탭에서 처리합니다.':sub==='좌표 변환'?'입력한 좌표는 브라우저에서 변환합니다.':'검색어와 클릭한 위치는 브이월드로 직접 전송합니다.'}}</p>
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
          <div class="radios"><label><input type="radio" v-model="type" value="ROAD">도로명주소</label><label><input type="radio" v-model="type" value="PARCEL">지번주소</label><label v-if="real&&sub==='단건 조회'"><input type="radio" v-model="type" value="PLACE">장소명</label></div>
          <template v-if="sub==='단건 조회'">
            <form @submit.prevent="run(()=>locate())"><input :aria-label="type==='PLACE'?'장소':'주소'" v-model="input" :placeholder="type==='PLACE'?'예) 서울시청':offline&&!real?'수림동 4-1':'조회할 주소를 입력하세요'"><button class="primary"><Search/>{{type==='PLACE'?'장소 검색':'주소 검색'}}</button></form>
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
          <template v-else>
            <label>주소 파일 (.csv 또는 .xlsx)<input type="file" :disabled="busy" accept=".csv,.xlsx" @change="upload($event)"></label>
            <template v-if="batch.length"><label>주소 열<select v-model="column" :disabled="busy"><option v-for="k in Object.keys(batch[0])">{{k}}</option></select></label>
              <button class="primary" @click="runBatch">일괄 지오코딩</button>
              <progress :max="batch.length" :value="progress"/><p>{{progress}} / {{batch.length}}건 처리, 성공 {{progress?Math.round((progress-failed.length)/progress*100):0}}%, 실패 {{failed.length}}건</p>
              <p v-for="r in failed.slice(0,100)">{{r[column]}} ({{r.error}})</p>
            </template>
          </template>
        </template>
      </template>
      <template v-if="tab===1">
        <h1>다중 필지 검색</h1>
        <p v-if="real" class="hint">서울시청 예시로 법정동 코드 1114010300, 지번 31을 입력하세요.</p>
        <label>법정동 코드<input v-model="district" inputmode="numeric" placeholder="예) 1114010300" maxlength="10"></label>
        <label>지번 목록<textarea v-model="lots" placeholder="4-1~30, -35~76, 산1-6"/></label>
        <div class="row"><button @click="run(()=>search(false))">PNU 변환</button><button class="primary" @click="run(()=>search(true))"><Search/>필지 검색</button></div>
        <h2>{{parcels.length}}개 필지 선택</h2>
        <div class="list"><button v-for="id in pnu" :disabled="!parcelRows(id).length" @click="view?.fit(parcelRows(id))">{{id}}<ChevronRight/></button></div>
        <button v-if="parcels[1]" @click="run(dissolve)"><Combine/>경계 합치기</button>
      </template>
      <template v-if="tab===2">
        <h1>브이월드 데이터 추출</h1>
        <label>레이어<select v-model="layer"><option v-for="(n,k) in layers" :value="k">{{n}}</option></select></label>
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
    <div v-show="!statsMode" class="connection"><Layers3/>{{offline&&mode!=='예제'?'브이월드 · '+(three?'3D':'2D'):status}}<span>{{tab===3&&!three&&snapPanel?.display.length?snapPanel.display.reduce((n,s)=>n+(s.shown&&s.transparency<100?s.rows.length:0),0):features.length}}개 객체</span></div>
  </section>
  <article>
    <MapView ref="view" @pick-face="id=>snapPanel?.pickFace(id)" :features="showResults||three?features:emptyRows" :sheets="tab===3&&!three&&!statsMode?snapPanel?.display:undefined" :statistics="overlays" @extent="receiveBounds" @identify="showStats" :mode="mode" :three="three" @flat="three=false" :token="key" :location="location" @click="p=>run(()=>clicked(p))" @status="updateStatus" @error="s=>mapWarning=s"/>
    <button class="toggle" aria-label="작업 패널 열기 또는 닫기" @click="sidebar=!sidebar"><PanelLeft/></button>
    <button class="stats-toggle" :aria-pressed="statsMode&&sidebar" aria-label="통계지도" title="통계지도와 레이어" @click="statsMode&&sidebar?statsMode=false:showStats()"><Layers3/><span>통계지도</span></button>
    <div class="map-toolbar">
      <div class="switch dimension" role="group" aria-label="지도 차원">
        <button :class="{active:!three}" :aria-pressed="!three" @click="three=false">2D</button>
        <button :class="{active:three}" :aria-pressed="three" @click="three=true">3D</button>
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
    <SpatialChat v-show="analysisMode" :focus="()=>view?.focus()" :features="features" :token="key" @draw="drawAnalysis" @reveal="drawer=false"/>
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
  <div class="settings" v-if="config">
    <div class="heading"><h2>브이월드 인증키</h2><button aria-label="설정 닫기" @click="closeKey"><X/></button></div>
    <input type="password" v-model="draft" aria-label="인증키" placeholder="개인 인증키" autocomplete="off" @keyup.enter="applyKey">
    <p role="alert" v-if="keyError">{{keyError}}</p>
    <p v-if="shared">이 탭의 공용 키 조회 {{publicQueries.toLocaleString('ko-KR')}}회 · 배경지도 제외</p>
    <p>{{shared?'비워 두고 적용하면 등록된 공용 키를 사용합니다.':''}} 개인 키는 탭을 새로고침하면 지워집니다.</p>
    <button class="primary" @click="applyKey">적용</button>
  </div>
  <div v-if="message||busy||warning||mapWarning" role="status" class="notice" :data-map-warning="!!mapWarning">{{busy?'처리 중…':message||warning||mapWarning}}<button v-if="!busy" @click="message='';warning='';mapWarning=''" aria-label="알림 닫기"><X/></button></div>
</main>
<footer><a v-if="features.some(f=>f.properties?.osm)" class="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a><span>EPSG:5186</span><span>X {{mouse[0].toFixed(2)}}　 Y {{mouse[1].toFixed(2)}}</span><span>줌 {{zoom.toFixed(1)}}</span><small :data-vworld="mode!=='예제'">{{mode==='예제'?'합성 공간 데이터':'국토교통부 브이월드(V-World)'}}</small></footer>
</template>
