<script setup lang="ts">
import {computed,defineAsyncComponent,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {FolderOpen,ArrowLeft,Building2,Camera,Route,Layers,Footprints,Landmark,MapPinned,Moon,Pause,Play,Sun,X} from 'lucide-vue-next'
import {seoul,type XY} from './geo'
import {streets} from './sceneTime'
import {addressLookup,placeLookup} from './vworld'
import type {Building} from './streetData'
import {streetBuildings} from './streetSources'
import type {RouteState} from './schoolPath'
import StreetTools from './StreetTools.vue'
import {streetScene,type View} from './streetScene'
import {buildingPoint} from './streetGround'
import type {StreetSurface,Backdrop} from './streetMap'
import {basin,terrainPoints,type District,type Terrain} from './floodModel'
import FloodView from './FloodView.vue'
import {practiceDistrict} from './floodPractice'

const props=defineProps<{center:XY,picked?:{automatic:boolean,dataset:string},token:string,real:boolean,flood:boolean,terrainReady:boolean,terrain:(points:XY[])=>Promise<Terrain>}>()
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
const backdrops=computed<Backdrop[]>(()=>cached.value?['건물 타일','평면']:['위성영상','기본지도','지형'])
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
  if(cached.value)return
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
    if(surface?.cache){
      terrainLabel.value='평면 지형 · 기기에서만 처리'
      void changeMap('건물 타일')
    }else if(surface){
      terrainLabel.value=surface.terrain?'브이월드 지형 L'+surface.terrain.level:'지형 미수신 (평면 표시)'
      void changeMap('위성영상')
    }
    source.value=rows?(surface?.cache?'GeoServer':'브이월드')+' 건물 '+rows.length+'개 · 층수 확인 '+rows.filter(b=>b.floors).length+'개':''
    walking.value=model.canWalk;available.value=true
    model.play(playing.value)
  }catch{warning.value='3D 거리를 그릴 수 없습니다. 브라우저의 WebGL 2 지원과 그래픽 가속 설정을 확인하세요.'}
}
type Target={label:string,point:XY,detail?:string}
const searching=ref(false),region=ref<keyof typeof streets|''>('')
const kind=ref('place'),query=ref(''),results=shallowRef<Target[]>([]),chosen=shallowRef<Target>()
const current=shallowRef<Target>({label:Math.hypot(props.center[0]-seoul[0],props.center[1]-seoul[1])<.0001?'서울 시청':'선택 지점',point:props.center})
const target=computed<Target|undefined>(()=>searching.value?chosen.value:region.value?{point:streets[region.value],label:region.value}:current.value)
// 처음 열거나 글자를 입력할 때는 조회하지 않는다. 지형 준비 중에는 마지막 선택만 보관한다.
function autoLoad(){
  queued.value=false
  if(!props.real||props.flood||!automatic.value||!target.value||busy.value||closed||available.value)return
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
  try{
    const points=terrainPoints(place.point)
    const [{buildings,layer,fallback,viaWfs},terrain]=await Promise.all([
      streetBuildings(props.token,place.point,!simulation&&dataset.value==='integrated'),
      props.terrain(points).catch(error=>{if(simulation)throw error;return undefined})
    ])
    if(closed)return
    if(simulation){
      if(!terrain)throw Error('지형 높이를 확인할 수 없습니다.')
      const field=basin(terrain.heights,buildings)
      current.value=place
      district.value={...terrain,buildings,field,source:'vworld'}
      emit('target',place.point)
      return
    }
    if(!terrain&&!buildings.length)throw Error('주변에 표시할 지형과 건물이 없습니다. 다른 지점을 선택하세요.')
    details.value=layer==='LT_C_BLDGINFO'?(viaWfs?'통합건물 WFS':'통합건물정보')+' · 등록 높이 '+buildings.filter(b=>b.registered).length+'개':
      (fallback?'통합정보 미수신 · ':'')+'도로명주소 건물'
    open(buildings,{points,terrain,token:props.token})
    if(available.value){
      current.value=place
      emit('target',place.point)
    }
  }catch(e){
    warning.value=e instanceof Error&&/^(주변에|도형의|국내 지도|브이월드|건물 수가|지형 높이)/.test(e.message)?e.message:'건물 정보를 읽지 못했습니다. 다른 지점을 선택하세요.'
  }finally{busy.value=false}
}
onMounted(()=>{
  dialog.value!.showModal()
  if(props.picked)autoLoad()
  if(!props.real&&!props.flood)open(null)
})
onBeforeUnmount(()=>{closed=true;model?.dispose();dialog.value?.close()})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="street-dialog" aria-label="3D 거리 상세" @cancel.prevent="cancel">
      <FloodView v-if="district" :district="district" :label="district.source==='practice'?'수림동 합성 지형':current.label" @choose="chooseAgain" @close="emit('close')"/>
      <template v-else>
      <div class="scene-frame" :inert="indoor||!!photo">
      <div ref="host" class="viewport" :class="{drawing:tool==='route'&&path.editing}"></div>
      <input v-if="!flood" hidden ref="cacheFile" type="file" accept=".geojson" aria-label="GeoServer 캐시 파일" @change="loadCache">
      <div class="street-head">
        <div class="back">
          <button class="panel" @click="emit('close')"><ArrowLeft/>지도 복귀</button>
          <button v-if="cached" class="panel" @click="closeCache"><X/>캐시 닫기</button>
          <button v-else-if="!real&&available&&!tool&&!flood" class="panel" :disabled="busy" aria-label="GeoServer 캐시 열기" @click="cacheFile?.click()"><FolderOpen/>건물 캐시</button>
          <button v-else-if="real&&available" class="panel" @click="chooseAgain"><MapPinned/>다른 지역</button>
          <button v-if="available&&source&&!cached" class="panel" @click="original" title="선택한 건물 또는 구역을 원본 3D 지도에서 열기"><Building2/>브이월드 원본 3D</button>
        </div>
        <div v-if="available" class="panel source">
          <strong>{{cached?'통합건물 캐시':source?current.label:'수림동 가상 거리'}}</strong>
          <span v-if="source">{{source}}</span>
          <span v-if="source">{{terrainLabel}}</span>
          <span v-if="source">{{details}}</span>
          <span>{{tool==='route'?'직접 그린 통학로':walking?'가상 보행':'보행 공간 부족'}}</span>
        </div>
      </div>
      <div v-if="available&&source" class="cartography">
        <div class="panel base-options" role="group" aria-label="거리 배경">
          <button v-for="layer in backdrops" :key="layer" :aria-pressed="background===layer" @click="changeMap(layer)">{{layer}}</button>
          <button :disabled="!model?.hasBuildings" aria-label="건물 표시" :aria-pressed="visible&&model?.hasBuildings" @click="visible=!visible;model?.buildings(visible)"><Building2/>건물</button>
        </div>
        <small>{{cached?'국토교통부 GIS건물통합정보 · GeoWebCache':'국토교통부 브이월드'}}</small>
        <span v-if="mapNotice" class="panel notice-text" role="status">{{mapNotice}}</span>
      </div>
      <p v-if="available&&warning" class="panel cache-warning" role="alert">{{warning}}<button aria-label="오류 닫기" @click="warning=''"><X/></button></p>
      <div v-if="!available" class="panel prompt">
        <h2><MapPinned/>{{flood?'전국 3D 침수 시뮬레이션':'전국 3D 거리 찾기'}}</h2>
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
          <p class="caption">{{searching?'검색어는 검색할 때 브이월드로 보냅니다. ':''}}선택한 곳 주변 약 320m × 320m의 건물과 지형을 브이월드에서 직접 읽습니다.</p>
          <p v-if="flood" class="caption">같은 지형에서 두 가지 강우 조건을 비교하고 시간별 집계를 저장합니다. 합성 지형은 QGIS용 격자도 저장할 수 있습니다. 재난 예보나 대피 판단에 사용하지 마세요.</p>
          <p v-else class="caption">파일 없이 통합건물 WFS를 조회하고, 자료가 없으면 도로명주소 건물을 사용합니다. 등록 높이가 없으면 층당 3.2m로 추정합니다. 외벽과 지붕 마감은 가상입니다.</p>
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
      <template v-else>
        <div v-if="selected" class="panel info" role="status">
          <div v-if="compact">
            <strong>{{selected.name||'이름 미등록 건물'}}</strong>
            <button class="zoom-in" @click="compact=false">건물 정보 펼치기</button>
          </div>
          <div v-else>
            <strong>{{selected.name||'이름 미등록 건물'}}</strong>
            <span v-if="selected.road">{{selected.road}}</span>
            <span v-if="selected.floors||selected.below">{{selected.floors?'지상 '+selected.floors+'층':''}} {{selected.below?'지하 '+selected.below+'층':''}}</span>
            <span v-if="selected.height">{{selected.registered?'등록 높이':source?'높이 추정':'예제 높이'}} {{selected.height.toFixed(1)}}m</span>
            <span v-else>높이와 지상 층수가 없어 윤곽만 표시합니다.</span>
            <span v-if="selected.area">건축면적 {{selected.area.toLocaleString('ko-KR',{maximumFractionDigits:2})}}㎡</span>
            <span v-if="selected.totalArea">연면적 {{selected.totalArea.toLocaleString('ko-KR',{maximumFractionDigits:2})}}㎡</span>
            <span v-if="selected.approved">사용승인 {{selected.approved}}</span>
            <span v-if="selected.useCode">건물용도 코드 {{selected.useCode}}</span>
            <button v-if="source&&!tool" class="zoom-in" @click="active='거리 상세';compact=true;model?.focus()">건물 확대</button>
          </div>
          <button aria-label="건물 정보 닫기" @click="model?.clear()"><X/></button>
        </div>
        <StreetTools v-if="tool" :mode="tool" :path="path" :center="current.point" :real="!!source&&!cached" :cached="cached" :token="cached?'':token"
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
          <span class="tip">{{active==='보행 시점'?'보행 눈높이 1.65m':'드래그로 회전하고 휠로 확대'}}<span v-if="visible&&(!source||model?.hasBuildings)">건물을 눌러 층수 확인</span></span>
        </div>
      </template>
      </div>
      <IndoorView v-if="indoor" @close="closeTool"/>
      <PanoramaView v-if="photo" :file="photo" @close="closeTool"/>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.street-dialog{position:fixed;inset:0;max-width:none;max-height:none;width:100%;height:100%;padding:0;margin:0;border:0;border-radius:0;overflow:hidden;background:var(--scene-menu);color:var(--scene-white);font:14px var(--body)}
.viewport{position:absolute;inset:0;cursor:grab}
.viewport:active{cursor:grabbing}
.viewport.drawing{cursor:crosshair}
.scene-frame{position:absolute;inset:0}
.dataset{display:block;margin-top:12px}
.cache-open,.cache-warning{display:flex;align-items:center;gap:8px}
.cache-open{padding:12px 0;margin:12px 0;border-block:1px solid var(--edge);flex-wrap:wrap}
.cache-open span{font-size:13px;color:var(--secondary);line-height:1.5;flex:1 1 160px}
.cache-warning{position:absolute;inset:30% 16px auto;margin:auto;max-width:430px;padding:12px;justify-content:space-between}
.places-tools{display:inline-flex;padding:4px;margin-bottom:8px;gap:4px}
.places-tools button{border:none;padding-inline:8px}
@media(max-width:650px),(max-height:530px){
  .places-tools{margin-bottom:4px;padding:0}
  .places-tools button{min-height:32px}
}
.panel{color:var(--ink);box-shadow:0 4px 16px var(--scene-shadow);border:1px solid var(--edge);background:var(--paper);border-radius:8px}
.street-head,.info,.choices,.actions,.view-modes,.time-modes,h2{display:flex;align-items:center;gap:8px}
.street-head{position:absolute;top:16px;left:16px;right:16px;justify-content:space-between;align-items:flex-start;pointer-events:none}
.street-head button{pointer-events:auto}
.street-head button:focus-visible{outline:3px solid var(--scene-focus);outline-offset:2px}
.source{padding:8px 12px;text-align:right}
.panel span{display:block;color:var(--secondary);font-size:13px;margin-top:4px}
.prompt{width:min(500px,calc(100% - 32px));padding:24px;max-height:calc(100% - 104px);overflow:auto}
h2{font-size:18px;margin:0}
.prompt p{line-height:1.65;margin:16px 0}
.choices{flex-wrap:wrap}
.choices .preview,.practice{width:100%}
.practice{margin-top:8px}
.prompt a{color:var(--action)}
.prompt,.dock{position:absolute;left:50%;transform:translateX(-50%)}
.prompt{top:50%;transform:translate(-50%,-50%)}
.dock{bottom:max(20px,env(safe-area-inset-bottom));text-align:center}
.actions{padding:8px;justify-content:center}
.view-modes,.time-modes{gap:4px}
.time-modes{padding-left:8px;border-left:1px solid var(--edge)}
button{font-size:14px;padding:8px 12px}
.actions button,.info button{border:0}
.actions button[aria-pressed=true]{background:var(--action);color:var(--paper)}
.tip{display:inline-block;background:var(--scene-panel);color:var(--scene-white);padding:4px 12px;border-radius:4px;font-size:13px;margin-top:8px}
.tip span{margin-left:12px;border-left:1px solid var(--scene-edge);padding-left:12px}
.info .zoom-in{color:var(--action);background:var(--selected);margin-top:8px}
.info{position:absolute;top:156px;max-height:calc(100% - 330px);overflow:auto;align-items:flex-start;right:16px;max-width:calc(100% - 32px);overflow-wrap:anywhere;padding:12px}
@media(max-width:650px){
  .street-head{top:8px;left:8px;right:8px}
  .info{right:8px;top:100px}
  .dock{width:calc(100% - 16px);max-width:354px;bottom:max(12px,env(safe-area-inset-bottom))}
  .actions{flex-direction:column;gap:4px}
  .time-modes{border:0;padding:0}
  button,.tip,.source,.panel span{font-size:12px}
  button{padding:8px;gap:4px;min-height:38px}
  .tip{padding:4px}.tip span{margin-left:4px;padding-left:4px}
}
@media(max-height:440px){.tip{display:none}.dock{bottom:4px}.street-head{top:4px}}
.pick-mode,.find{display:flex;gap:8px;align-items:center}
.pick-mode{margin:20px 0 16px}
.pick-mode button{flex:1;padding-inline:4px}
.prompt .automatic{display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer}
.prompt .automatic input{width:17px;height:17px;min-height:0;accent-color:var(--action)}
@media(max-width:410px){.pick-mode{gap:4px}.pick-mode button{white-space:normal;word-break:keep-all;padding:4px;min-height:46px}}
.pick-mode button[aria-pressed=true],.matches button[aria-pressed=true]{color:var(--action);border-color:var(--action);background:var(--selected)}
.prompt select,.prompt input{font-size:14px;padding:8px;min-height:40px;margin:0}
.prompt label select{margin-top:8px}
.find select{width:100px;flex-shrink:0}
.find button{flex-shrink:0;min-height:40px}
.matches{display:grid;gap:4px;max-height:24vh;overflow:auto;margin:8px 0}
.matches button{display:block;text-align:left;white-space:normal;overflow-wrap:anywhere}
.prompt .caption{font-size:13px;color:var(--secondary);margin:12px 0}
.street-head .back{display:flex;gap:8px;flex-wrap:wrap;flex-shrink:0}
.source{max-width:min(50%,420px);overflow-wrap:anywhere}
.source strong{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
@media(max-width:560px){
  .prompt{padding:16px}
  .find{flex-wrap:wrap}
  .find select{width:100%}
  .find input{flex:1;min-width:0}
  .street-head .back{flex-direction:column;gap:4px}
  .source{max-width:calc(100% - 112px)}
  .info{top:136px}
}
.cartography{position:absolute;left:16px;top:72px;display:grid;justify-items:start;gap:8px}
.base-options{display:flex;padding:4px;gap:4px}
.base-options button{border:0;background:transparent;font-size:13px;padding:8px}
.base-options button[aria-pressed=true]{color:var(--paper);background:var(--action)}
.cartography small{background:var(--scene-panel);padding:4px 8px;border-radius:4px;color:var(--scene-white);font-size:12px}
.notice-text{font-size:13px;padding:8px;max-width:calc(100vw - 32px)}
@media(max-width:800px){
  .street-head .back{flex-direction:column;gap:4px}
  .source{max-width:calc(100% - 136px);padding:8px}
  .cartography{top:144px;left:8px;gap:4px}
  .info{top:224px;max-height:min(36vh,calc(100% - 400px));overflow:auto}
  .cartography:has(.notice-text)~.info{top:256px;max-height:max(90px,calc(100% - 440px))}
  .base-options button{font-size:12px;padding:4px 8px;min-height:32px}
}
@media(max-height:530px){
  .source span:nth-of-type(n+3),.tip{display:none}
  .cartography{top:56px;left:8px}
  .street-head .back{flex-direction:row;flex-shrink:1}
  .base-options button{min-height:28px;padding:4px}
  .info,.cartography:has(.notice-text)~.info{top:144px;max-height:24vh;overflow:auto}
}
@media(max-width:620px) and (max-height:530px){
  .street-head .back{flex-direction:column}
  .street-head .back button{min-height:28px;padding:4px}
  .cartography{top:112px}
  .info,.cartography:has(.notice-text)~.info{top:104px;z-index:1;max-height:22vh}
  .actions{gap:0;padding:2px}
  .actions button{padding:4px;min-height:30px}
}
</style>
