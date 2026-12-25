<script setup lang="ts">
import {computed,defineAsyncComponent,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {FolderOpen,ArrowLeft,Building2,Camera,Route,Layers,Footprints,Landmark,MapPinned,Moon,Pause,Play,Sun,X} from 'lucide-vue-next'
import {seoul,type XY} from '../../core/geo'
import {streets} from '../scene/sceneTime'
import {heightLegend,heightKeys,heightStats,officialNote,type Evidence,type OfficialState} from './heightEvidence'
import {addressLookup,placeLookup,publicMapKey} from '../../api/vworld'
import type {Building} from './streetData'
import {streetBuildings} from './streetSources'
import type {RouteState} from './schoolPath'
import type {TerrainMode} from '../terrain/terrain'
import StreetTools from './StreetTools.vue'
import {streetScene,type View} from './streetScene'
import {buildingPoint} from './streetGround'
import type {StreetSurface,Backdrop} from '../../api/streetMap'
import {basin,terrainPoints,type District,type Terrain} from '../flood/floodModel'
import FloodView from '../flood/FloodView.vue'
import {practiceDistrict} from '../flood/floodPractice'

const props=defineProps<{center:XY,terrainMode?:TerrainMode,standalone?:boolean,picked?:{automatic:boolean,dataset:string,overview?:boolean},token:string,real:boolean,flood:boolean,terrainReady:boolean,terrain:(points:XY[])=>Promise<Terrain>}>()
const NationalPicker=defineAsyncComponent(()=>import('./NationalPicker.vue'))
const IndoorView=defineAsyncComponent(()=>import('./IndoorView.vue'))
const PanoramaView=defineAsyncComponent(()=>import('./PanoramaView.vue'))
const district=shallowRef<District>()
const dataset=ref(props.picked?.dataset??'integrated')
const automatic=ref(props.picked?.automatic??true)
const queued=ref(false)
const details=ref('')
const tool=ref<'route'|'photo'>()
const indoor=ref(false),photo=shallowRef<File>()
const path=shallowRef<RouteState>({points:[],length:0,distance:0,walking:false,editing:false,message:''})
let lastFocus:HTMLElement|undefined
function showTool(next:'route'|'photo'|'indoor'){
  lastFocus=document.activeElement as HTMLElement
  model?.play(false)
  if(next==='indoor')indoor.value=true
  else{
    tool.value=next
    if(next==='route')model?.route('edit')
  }
}
function closeTool(){
  if(photo.value){photo.value=undefined;return}
  if(tool.value==='route'){model?.route('exit');active.value='거리 상세'}
  tool.value=undefined;indoor.value=false
  model?.play(playing.value)
  nextTick(()=>lastFocus?.focus({preventScroll:true}))
}
function cancel(){
  if(photo.value||tool.value||indoor.value)closeTool()
  else emit('close')
}
const emit=defineEmits<{close:[],pick:[automatic:boolean,dataset:string],target:[point:XY],original:[point:XY]}>()
const dialog=ref<HTMLDialogElement>(),host=ref<HTMLElement>()
const views=[['도시 전경',Landmark],['거리 상세',Building2],['보행 시점',Footprints]] as const
const active=ref<View>('거리 상세'),night=ref(false),available=ref(false),walking=ref(false)
const playing=ref(!matchMedia('(prefers-reduced-motion: reduce)').matches)
const selected=shallowRef<Building>(),source=ref(''),busy=ref(false),warning=ref('')
const compact=ref(false)
const cacheFile=ref<HTMLInputElement>()
const cached=ref(false)
const backdrops=computed<Backdrop[]>(()=>national.value?[]:cached.value?['건물 타일','평면']:['위성영상','기본지도','지형'])
const background=ref<Backdrop>('지형'),visible=ref(true),terrainLabel=ref(''),mapNotice=ref('')
let model:ReturnType<typeof streetScene>|undefined,closed=false,revision=0
async function changeMap(name:Backdrop){
  if(!model?.layer)return
  const id=++revision
  mapNotice.value=name==='지형'?'':name+' 불러오는 중…'
  const ok=await model.layer(name)
  if(closed||id!==revision)return
  background.value=ok?name:'지형'
  mapNotice.value=ok?'':name+' 불러오기 실패 · '+(model?.hasTerrain?'지형':'평면')+' 표시'
}
function original(){
  if(cached.value||national.value)return
  const p=selected.value?buildingPoint(current.value.point,selected.value):current.value.point
  emit('original',p)
  emit('close')
}
function view(next:View){
  selected.value=undefined
  active.value=next;model?.view(next)
}
function open(rows:Building[]|null,surface?:StreetSurface){
  warning.value=''
  try{
    model=streetScene(host.value!,rows,b=>{compact.value=false;selected.value=b},surface,state=>path.value=state)
    if(national.value){
      const heights=area.value!.heights
      terrainLabel.value='표고 '+Math.min(...heights).toFixed(1)+'~'+Math.max(...heights).toFixed(1)+'m · 30m 간격 보간'
    }else if(surface?.cache){
      terrainLabel.value='평면 지형 · 기기에서만 처리'
      void changeMap('건물 타일')
    }else if(surface){
      terrainLabel.value=surface.terrain?'브이월드 지형 L'+surface.terrain.level:'지형 미수신 (평면 표시)'
      void changeMap('위성영상')
    }
    source.value=rows&&national.value?'건물 '+rows.length+'개 · 추가 공개 외곽 '+(area.value?.evidence?.other??0)+'개':
      rows?(surface?.cache?'GeoServer':'브이월드')+' 건물 '+rows.length+'개 · 층수 확인 '+rows.filter(b=>b.floors).length+'개':''
    walking.value=model.canWalk;available.value=true
    model.play(playing.value)
  }catch{warning.value='3D 거리를 그릴 수 없습니다. 브라우저의 WebGL 2 지원과 그래픽 가속 설정을 확인하세요.'}
}
type Target={label:string,point:XY,detail?:string}
const searching=ref(false),region=ref<keyof typeof streets|''>('')
const kind=ref('place'),query=ref(''),results=shallowRef<Target[]>([]),chosen=shallowRef<Target>()
const current=shallowRef<Target>({label:Math.hypot(props.center[0]-seoul[0],props.center[1]-seoul[1])<.0001?'서울 시청':'선택 지점',point:props.center})
const target=computed<Target|undefined>(()=>searching.value?chosen.value:region.value?{point:streets[region.value],label:region.value}:current.value)
const evidence=ref(false)
const comparison=shallowRef<Evidence>()
const report=computed(()=>area.value?.evidence??comparison.value)
function toggleEvidence(){
  evidence.value=!evidence.value
  model?.evidence(evidence.value)
}
const national=ref(!!props.standalone)
const area=shallowRef<District>()
const site=shallowRef<XY>(props.center)
let request:AbortController|undefined
function selectNational(point:XY){
  queued.value=false
  chooseAgain()
  national.value=true
  site.value=point
}
watch(()=>props.standalone,value=>{
  if(value&&!national.value&&!district.value&&!available.value)selectNational(target.value?.point??props.center)
})
function experiment(){
  const d=area.value
  if(!d)return
  chooseAgain()
  district.value=d
}
async function openNational(point:XY,simulation:boolean,official:boolean){
  if(busy.value||closed)return
  busy.value=true;warning.value='';site.value=point
  const controller=request=new AbortController()
  try{
    const points=terrainPoints(point)
    const {nationalTiles}=await import('./nationalTiles')
    const data=await nationalTiles(points,controller.signal)
    if(closed)return
    let state:OfficialState='off',uncounted=false
    // 사용자가 직접 선택할 때만 실행한다. 좌표와 공식 건물 응답은 브라우저 밖에 저장하지 않는다.
    if(official&&!data.buildError){
      try{
        const key=props.token||await publicMapKey()
        if(closed)return
        if(!key)throw Error()
        const info=await streetBuildings(key,point,true)
        if(closed)return
        const {enrichBuildings}=await import('./officialBuildings')
        uncounted=info.uncounted
        data.buildings=enrichBuildings(data.buildings,info.buildings,info.layer==='LT_C_BLDGINFO')
        state=data.buildings.some(row=>row.official)?'updated':'unchanged'
      }catch{state='failed'}
      if(closed)return
    }
    const terrain={heights:data.heights,level:0}
    const report=heightStats(data.buildings,state,uncounted)
    area.value={...data,source:'national',level:0,evidence:report,field:basin(data.heights,data.buildings,true)}
    const regionName=Object.entries(streets).find(([,p])=>p[0]===point[0]&&p[1]===point[1])?.[0]
    current.value={label:regionName||'선택 지점',point}
    if(simulation){experiment();return}
    details.value=data.buildError?'건물 자료 확인 실패 · 지형만 표시':!data.buildings.length?'등록 건물 없음 · 지형만 표시':
      '명시 높이 '+report.counts.record+'개 · 위성 추정 '+report.counts.satellite+'개'
    open(data.buildings,{points,terrain,token:''})
    if(available.value)view('도시 전경')
  }catch(e){
    if(!closed)warning.value=e instanceof Error&&/^(전국 지형|육지 높이|국내 지도)/.test(e.message)?e.message:'지형과 건물을 표시할 수 없습니다. 다른 위치에서 다시 시도하세요.'
  }finally{
    controller.abort()
    request=undefined
    busy.value=false
  }
}
// 처음 열거나 글자를 입력할 때는 조회하지 않는다. 지형 준비 중에는 마지막 선택만 보관한다.
function autoLoad(){
  queued.value=false
  if(national.value||!props.real||props.flood||!automatic.value||!target.value||busy.value||closed||available.value)return
  if(!props.terrainReady){queued.value=true;return}
  void load()
}
watch(()=>props.terrainReady,ready=>{if(ready&&queued.value)autoLoad()})
function resetSearch(){
  queued.value=false
  chosen.value=undefined;results.value=[];warning.value=''
}
function switchMode(search:boolean){
  searching.value=search;resetSearch()
}
async function find(){
  const text=query.value.trim()
  if(!text||busy.value)return
  resetSearch();busy.value=true
  try{
    if(kind.value==='place'){
      const rows=await placeLookup(props.token,text)
      if(!closed)results.value=rows.map(r=>({label:String(r.address),point:[r.lon,r.lat],detail:r.road||r.parcel}))
    }else{
      const row=await addressLookup(props.token,kind.value,text)
      if(!closed)chosen.value={label:row.address,point:[row.lon,row.lat]}
    }
  }catch(e){
    warning.value=e instanceof Error&&/^(주소를|장소를|브이월드)/.test(e.message)?e.message:'위치를 찾지 못했습니다. 지역명과 검색어를 확인하세요.'
  }finally{busy.value=false}
  if(chosen.value)autoLoad()
}
async function loadCache(){
  const file=cacheFile.value?.files?.[0]
  if(busy.value||!file)return
  queued.value=false
  cacheFile.value!.value=''
  busy.value=true;warning.value=''
  try{
    const {readBuildingCache,cacheCanvas}=await import('./buildingCache')
    const {center,tiles,buildings,created}=await readBuildingCache(file)
    const points=terrainPoints(center)
    const cache=await cacheCanvas(tiles,points)
    if(closed)return
    chooseAgain()
    cached.value=true
    details.value='타일 '+tiles.length+'장 · '+new Date(created).toLocaleDateString('ko-KR')+' 생성'
    open(buildings,{points,token:'',cache})
    if(!available.value)cached.value=false
  }catch(e){
    warning.value=e instanceof Error&&/^(통합건물 캐시|5MB 이내)/.test(e.message)?e.message:'건물 캐시를 열 수 없습니다. 파일을 확인하세요.'
  }finally{busy.value=false}
}
function closeCache(){
  chooseAgain()
  if(!props.real)open(null)
}
function chooseAgain(){
  area.value=undefined;evidence.value=false;comparison.value=undefined
  cached.value=false;warning.value=''
  district.value=undefined
  tool.value=undefined;photo.value=undefined;indoor.value=false;details.value=''
  path.value={points:[],length:0,distance:0,walking:false,editing:false,message:''}
  revision++
  visible.value=true;terrainLabel.value=mapNotice.value='';background.value='지형'
  model?.dispose();model=undefined
  available.value=night.value=false
  active.value='거리 상세'
  selected.value=undefined;source.value=''
  region.value='';query.value=''
  switchMode(false)
}
async function load(simulation=false){
  const place=target.value
  if(!place||busy.value)return
  queued.value=false
  busy.value=true;warning.value=''
  const controller=request=new AbortController()
  try{
    const points=terrainPoints(place.point)
    const {compareStreet}=await import('./compareStreet')
    if(closed||national.value)return
    const [{buildings,report:stats,title,originalCount},terrain]=await Promise.all([
      compareStreet(props.token,place.point,dataset.value==='integrated',points,controller.signal),
      props.terrain(points).catch(error=>{if(simulation)throw error;return undefined})
    ])
    if(closed||national.value)return
    if(simulation){
      if(!terrain)throw Error('지형 높이를 확인할 수 없습니다.')
      const field=basin(terrain.heights,buildings)
      current.value=place
      district.value={...terrain,buildings,field,source:'vworld',evidence:stats}
      emit('target',place.point)
      return
    }
    if(!terrain&&!buildings.length)throw Error('주변에 표시할 지형과 건물이 없습니다. 다른 지점을 선택하세요.')
    comparison.value=stats
    details.value=buildings.length?title:'두 자료에서 건물 미확인 · 지형만 표시'
    open(buildings,{points,terrain,token:props.token})
    source.value='브이월드 건물 '+originalCount+'개 · 전체 '+buildings.length+'개'
    if(available.value){
      if(props.picked?.overview)view('도시 전경')
      current.value=place
      emit('target',place.point)
    }
  }catch(e){
    if(closed||national.value)return
    warning.value=e instanceof Error&&/^(주변에|도형의|국내 지도|브이월드|건물 수가|지형 높이)/.test(e.message)?e.message:'건물 정보를 읽지 못했습니다. 다른 지점을 선택하세요.'
  }finally{
    controller.abort()
    if(request===controller)request=undefined
    busy.value=false
  }
}
onMounted(()=>{
  dialog.value!.showModal()
  if(national.value)return
  if(props.picked)autoLoad()
  if(!props.real&&!props.flood)open(null)
})
onBeforeUnmount(()=>{closed=true;request?.abort();model?.dispose();dialog.value?.close()})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="street-dialog" aria-label="3D 거리 상세" @cancel.prevent="cancel">
      <FloodView v-if="district" :district="district" :label="district.source==='practice'?'수림동 합성 지형':current.label" @choose="chooseAgain" @close="emit('close')"/>
      <template v-else>
      <div class="scene-frame" :inert="indoor||!!photo">
      <div ref="host" class="viewport" :class="{drawing:tool==='route'&&path.editing}"></div>
      <input v-if="!flood" hidden ref="cacheFile" type="file" accept=".geojson" aria-label="GeoServer 캐시 파일" @change="loadCache">
      <div v-if="national&&!available" class="national-select">
        <div class="national-top">
          <button @click="emit('close')"><ArrowLeft/>지도 복귀</button>
          <strong>전국 지형과 건물</strong>
          <button v-if="real&&!standalone" :disabled="busy" @click="national=false;chooseAgain()">브이월드</button>
        </div>
        <p v-if="warning" role="alert">{{warning}}</p>
        <NationalPicker :center="site" :terrain-mode="terrainMode" :busy="busy" :flood="flood" @load="openNational"/>
      </div>
      <div v-else class="street-head">
        <div class="back">
          <button class="panel" @click="emit('close')"><ArrowLeft/>지도 복귀</button>
          <template v-if="national">
            <button class="panel" @click="chooseAgain"><MapPinned/>다른 지역</button>
            <button class="panel" @click="experiment">이곳 침수 실험</button>
          </template>
          <button v-else-if="cached" class="panel" @click="closeCache"><X/>캐시 닫기</button>
          <button v-else-if="!real&&available&&!tool&&!flood" class="panel" :disabled="busy" aria-label="GeoServer 캐시 열기" @click="cacheFile?.click()"><FolderOpen/>건물 캐시</button>
          <button v-else-if="real&&available" class="panel" @click="chooseAgain"><MapPinned/>다른 지역</button>
          <button v-if="available&&source&&!cached&&!national" class="panel" @click="original" title="선택한 건물 또는 구역을 원본 3D 지도에서 열기"><Building2/>브이월드 원본 3D</button>
        </div>
        <div v-if="available" class="panel source">
          <strong>{{cached?'통합건물 캐시':source?current.label:'수림동 가상 거리'}}</strong>
          <span v-if="source">{{national&&area&&!area.buildings.length?details:source}}</span>
          <span v-if="report&&officialNote(report)">{{officialNote(report)}}</span>
          <span v-if="source">{{terrainLabel}}</span>
          <span v-if="source&&(!national||area?.buildings.length)">{{details}}</span>
          <span>{{tool==='route'?'직접 그린 통학로':walking?'가상 보행':'보행 공간 부족'}}</span>
        </div>
      </div>
      <div v-if="available&&source" class="cartography">
        <div class="panel base-options" role="group" aria-label="거리 배경">
          <button v-for="layer in backdrops" :key="layer" :aria-pressed="background===layer" @click="changeMap(layer)">{{layer}}</button>
          <button v-if="report&&model?.hasBuildings" :disabled="!visible" :aria-pressed="evidence" @click="toggleEvidence">높이 근거</button>
          <button :disabled="!model?.hasBuildings" aria-label="건물 표시" :aria-pressed="visible&&model?.hasBuildings" @click="visible=!visible;model?.buildings(visible)"><Building2/>건물</button>
        </div>
        <div v-if="evidence&&visible&&report" class="panel height-key" role="region" aria-label="건물 높이 근거">
          <span v-for="key in heightKeys" :key="key"><svg viewBox="0 0 12 12" aria-hidden="true"><rect width="12" height="12" rx="2" :fill="heightLegend[key].color"/></svg>{{heightLegend[key].title}} {{report.counts[key]}}개</span>
        </div>
        <small>{{national?'Mapzen · Copernicus · Overture · © OpenStreetMap contributors · GBHM':cached?'국토교통부 GIS건물통합정보 · GeoWebCache':comparison&&comparison.state!=='unavailable'?'브이월드 · Overture · © OpenStreetMap contributors · GBHM':'국토교통부 브이월드'}}</small>
        <span v-if="mapNotice" class="panel notice-text" role="status">{{mapNotice}}</span>
      </div>
      <p v-if="available&&warning" class="panel cache-warning" role="alert">{{warning}}<button aria-label="오류 닫기" @click="warning=''"><X/></button></p>
      <div v-if="!available&&!national" class="panel prompt">
        <h2><MapPinned/>{{flood?'전국 3D 침수 시뮬레이션':'전국 3D 거리 찾기'}}</h2>
        <button class="practice" :disabled="busy" @click="selectNational(target?.point??center)">전국 지형으로 열기 · 브이월드 없이 이용</button>
        <template v-if="real">
          <div class="pick-mode">
            <button :aria-pressed="!searching" :disabled="busy" @click="switchMode(false)">지역 선택</button>
            <button :aria-pressed="searching" :disabled="busy" @click="switchMode(true)">주소·장소 검색</button>
            <button v-if="!flood" :disabled="busy||!terrainReady" aria-label="지도에서 지점 선택" @click="emit('pick',automatic,dataset)">지도에서 선택</button>
          </div>
          <label v-if="!searching">지역 바로가기
            <select v-model="region" :disabled="busy" @change="resetSearch();autoLoad()">
              <option value="">{{current.label}} (지도 중심)</option>
              <option v-for="(_,name) in streets" :key="name" :value="name">{{name}}</option>
            </select>
          </label>
          <form v-else @submit.prevent="find" autocomplete="off">
            <div class="find">
              <select v-model="kind" aria-label="검색 유형" :disabled="busy" @change="resetSearch">
                <option value="place">장소명</option>
                <option value="ROAD">도로명</option>
                <option value="PARCEL">지번</option>
              </select>
              <input v-model="query" aria-label="검색어" :disabled="busy" maxlength="120" :placeholder="kind==='place'?'예) 여수역':kind==='ROAD'?'시·군·구와 도로명, 건물번호':'시·군·구와 동·리, 지번'" @input="resetSearch">
              <button :disabled="busy||!query.trim()">검색</button>
            </div>
            <div v-if="results.length" class="matches">
              <button type="button" v-for="(item,i) in results" :key="i" :disabled="busy" :aria-pressed="chosen===item" @click="chosen=item;warning='';autoLoad()">
                {{item.label}}<span v-if="item.detail">{{item.detail}}</span>
              </button>
            </div>
            <p v-if="chosen" role="status">선택한 위치 <strong>{{chosen.label}}</strong></p>
          </form>
          <label v-if="!flood" class="dataset">건물 자료
            <select v-model="dataset" aria-label="건물 자료" :disabled="busy">
              <option value="integrated">통합건물정보 (등록 높이 우선)</option>
              <option value="address">도로명주소 건물 (층수 기준)</option>
            </select>
          </label>
          <label v-if="!flood" class="automatic">
            <input type="checkbox" v-model="automatic" :disabled="busy" @change="queued=false">선택하면 자동으로 열기
          </label>
          <p v-if="queued" role="status">지형 준비가 끝나면 선택한 곳을 엽니다.</p>
          <p class="caption">{{searching?'검색어는 검색할 때 브이월드로 보냅니다. ':''}}주변 320m × 320m의 브이월드 건물과 공개 외곽을 기기에서 자동 대조합니다. 높이는 명시값, 층수, 위성 추정 순으로 쓰고 모두 없으면 6m로 가정합니다.</p>
          <p v-if="flood" class="caption">같은 지형에서 두 가지 강우 조건을 비교하고 시간별 집계를 저장합니다. 합성 지형은 QGIS용 격자도 저장할 수 있습니다. 재난 예보나 대피 판단에 사용하지 마세요.</p>
          <p v-else class="caption">파일 없이 통합건물 WFS를 조회하고, 자료가 없으면 도로명주소 건물을 사용합니다. 외벽과 경사 지붕은 가상 표현입니다.</p>
        </template>
        <p v-if="!real&&flood" class="caption">수림동의 합성 지형에서 강우 조건을 비교하고 QGIS용 격자를 저장할 수 있습니다. 실제 지형은 <a href="https://geo-workbench-33r.pages.dev/#flood" target="_blank" rel="noopener noreferrer">운영 지도</a>에서 확인하세요.</p>
        <div v-if="!flood" class="cache-open">
          <button :disabled="busy" @click="cacheFile?.click()"><FolderOpen/>GeoServer 캐시 열기</button>
          <span>선택 사항 · 파일은 기기에서만 엽니다. <a href="guides/spatial-analysis/#building-cache" target="_blank" rel="noopener noreferrer">캐시 만들기</a></span>
        </div>
        <p v-if="warning" role="alert">{{warning}}</p>
        <div v-if="real" class="choices">
          <button v-if="!flood" class="primary" :disabled="busy||!target||!terrainReady" @click="load()">{{busy?'조회 중…':'브이월드 건물 불러오기'}}</button>
          <button :class="flood?'primary':'preview'" :disabled="busy||!target||!terrainReady" @click="load(true)">{{busy?'자료 조회 중…':terrainReady?'침수 시뮬레이션 시작':'지형 준비 중…'}}</button>
          <button v-if="!flood" class="preview" :disabled="busy" @click="queued=false;open(null)">가상 거리 보기</button>
        </div>
        <button v-if="flood" :disabled="busy" class="practice" @click="district=practiceDistrict()">합성 지형으로 연습</button>
      </div>
      <template v-else-if="available">
        <div v-if="selected" class="panel info" role="status">
          <div v-if="compact">
            <strong>{{selected.name||'이름 미등록 건물'}}</strong>
            <button class="zoom-in" @click="compact=false">건물 정보 펼치기</button>
          </div>
          <div v-else>
            <strong>{{selected.name||'이름 미등록 건물'}}</strong>
            <span v-if="selected.road">{{selected.road}}</span>
            <span v-if="selected.floors||selected.below">{{selected.floors?'지상 '+selected.floors+'층':''}} {{selected.below?'지하 '+selected.below+'층':''}}</span>
            <span v-if="selected.heightSource&&!selected.floors">층수 미상 · 창문 배치는 가상 표현입니다.</span>
            <span v-if="selected.supplemental">공개 외곽으로 자동 보완</span>
            <span v-if="selected.publicHeight">공개 자료로 높이 보완</span>
            <span v-if="selected.official">{{selected.official==='integrated'?'국토부 통합건물':'도로명주소 건물'}} 반영</span>
            <span v-if="selected.height">{{selected.heightSource==='assumed'?'가정 높이':comparison&&selected.registered&&!selected.publicHeight&&!selected.supplemental?'등록 높이':selected.heightSource?heightLegend[selected.heightSource].title:selected.registered?'등록 높이':source?'높이 추정':'예제 높이'}} {{selected.height.toFixed(1)}}m</span>
            <span v-else>높이와 지상 층수가 없어 윤곽만 표시합니다.</span>
            <span v-if="selected.area">건축면적 {{selected.area.toLocaleString('ko-KR',{maximumFractionDigits:2})}}㎡</span>
            <span v-if="selected.totalArea">연면적 {{selected.totalArea.toLocaleString('ko-KR',{maximumFractionDigits:2})}}㎡</span>
            <span v-if="selected.approved">사용승인 {{selected.approved}}</span>
            <span v-if="selected.useCode">건물용도 코드 {{selected.useCode}}</span>
            <button v-if="source&&!tool" class="zoom-in" @click="active='거리 상세';compact=true;model?.focus()">건물 확대</button>
          </div>
          <button aria-label="건물 정보 닫기" @click="model?.clear()"><X/></button>
        </div>
        <StreetTools v-if="tool" :mode="tool" :path="path" :center="current.point" :real="!!source&&!cached&&!national" :cached="cached||national" :token="cached||national?'':token"
          :building="source&&selected?buildingPoint(current.point,selected):undefined"
          @close="closeTool" @action="name=>model?.route(name)" @seek="n=>model?.seek(n)" @photo="file=>photo=file"/>
        <div v-else class="dock">
          <div class="panel places-tools" role="group" aria-label="거리 탐색">
            <button @click="showTool('route')"><Route/>통학로</button>
            <button @click="showTool('indoor')"><Layers/>실내지도</button>
            <button @click="showTool('photo')"><Camera/>거리뷰</button>
          </div>
          <div class="panel actions">
            <div class="view-modes">
              <button v-for="[name,icon] in views" :key="name" :aria-pressed="active===name" :disabled="name==='보행 시점'&&!walking" @click="view(name)">
                <component :is="icon"/>{{name}}
              </button>
            </div>
            <div class="time-modes">
              <button @click="night=!night;model?.night(night)"><Sun v-if="night"/><Moon v-else/>{{night?'낮':'저녁'}}</button>
              <button v-if="walking" @click="playing=!playing;model?.play(playing)"><Pause v-if="playing"/><Play v-else/>{{playing?'동작 멈춤':'동작 재생'}}</button>
            </div>
          </div>
          <span class="tip">{{active==='보행 시점'?'보행 눈높이 1.65m':'드래그로 회전하고 휠로 확대'}}<span v-if="visible&&(!source||model?.hasBuildings)">{{national?'건물을 눌러 높이 근거 확인':'건물을 눌러 층수 확인'}}</span></span>
        </div>
      </template>
      </div>
      <IndoorView v-if="indoor" @close="closeTool"/>
      <PanoramaView v-if="photo" :file="photo" @close="closeTool"/>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped src="../../design/components/street/StreetView.css"></style>
