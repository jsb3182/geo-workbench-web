<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import maplibre from 'maplibre-gl'
import {Box,ExternalLink,FileUp,Layers3,Minus,Plus,ScanSearch,X} from 'lucide-vue-next'
import {indoorExample,readIndoorFile,type IndoorFloor,type RoomKind} from './indoorData'

const emit=defineEmits<{close:[]}>()
const close=ref<HTMLButtonElement>(),input=ref<HTMLInputElement>(),host=ref<HTMLElement>()
const floors=shallowRef<IndoorFloor[]>([]),index=ref(0),chosen=ref(-1)
const floor=computed(()=>floors.value[index.value])
const room=computed(()=>floor.value?.rooms[chosen.value])
const demo=ref(false),busy=ref(false),ready=ref(false),tilted=ref(false),error=ref('')
const colors:Record<RoomKind,string>={'일반실':'--scene-water','통로':'--scene-focus','층간 이동':'--scene-dawn','공용 공간':'--scene-mint'}
const names=shallowRef<{name:string,x:number,y:number}[]>([])
let map:maplibre.Map|undefined,observer:ResizeObserver|undefined,revision=0

// 지명 글꼴이나 배경지도 요청 없이 현재 화면에서 겹치지 않는 구역명만 표시한다.
function locateNames(){
  if(!map||!host.value||!floor.value)return
  const labels:typeof names.value=[]
  const {clientWidth:w,clientHeight:h}=host.value
  for(const r of floor.value.rooms){
    const {x,y}=map.project(r.anchor)
    if(x<36||x>w-36||y<16||y>h-16||labels.some(t=>Math.abs(t.x-x)<76&&Math.abs(t.y-y)<28))continue
    labels.push({name:r.name,x,y})
    if(labels.length===32)break
  }
  names.value=labels
}
function fit(all=false){
  if(!ready.value||!map||!host.value)return
  const bounds=(!all&&room.value?room.value:floor.value).bounds
  const padding=Math.min(72,Math.min(host.value.clientWidth,host.value.clientHeight)*.13)
  map.fitBounds(bounds,{padding,maxZoom:23,duration:0})
  map.setPitch(tilted.value?42:0)
}
function select(id:number,zoom=false){
  chosen.value=id
  map?.setFilter('chosen',['==',['get','id'],id])
  if(zoom)fit()
}
function showFloor(){
  if(!ready.value||!map)return
  const style=getComputedStyle(host.value!)
  const layer=map.getSource('rooms') as maplibre.GeoJSONSource
  layer.setData({type:'FeatureCollection',features:floor.value.rooms.map(({kind,geometry},id)=>({
    type:'Feature',geometry,properties:{id,floor:index.value,color:style.getPropertyValue(colors[kind]).trim()}
  }))})
  select(-1)
  fit(true)
  locateNames()
}
function toggleTilt(){
  if(!map||!ready.value)return
  tilted.value=!tilted.value
  map.setLayoutProperty('volume','visibility',tilted.value?'visible':'none')
  map.setPitch(tilted.value?42:0)
}
function dispose(){
  observer?.disconnect()
  map?.remove()
  map=undefined
  ready.value=false
  names.value=[]
}
function openMap(){
  const container=host.value!
  const style=getComputedStyle(container)
  const m=map=new maplibre.Map({
    container,style:{version:8,sources:{},layers:[]},attributionControl:false,renderWorldCopies:false,
    pitchWithRotate:false,touchPitch:false,dragRotate:false,maxZoom:24,center:floor.value.rooms[0].anchor,zoom:18
  })
  m.touchZoomRotate.disableRotation()
  m.on('error',()=>{if(m===map)error.value='실내 도면을 표시할 수 없습니다. 파일과 그래픽 설정을 확인하세요.'})
  m.on('load',()=>{
    if(m!==map)return
    m.addSource('rooms',{type:'geojson',data:{type:'FeatureCollection',features:[]},tolerance:0,maxzoom:22})
    m.addLayer({id:'zones',source:'rooms',type:'fill',paint:{'fill-color':['get','color'],'fill-opacity':.72}})
    m.addLayer({id:'volume',source:'rooms',type:'fill-extrusion',layout:{visibility:'none'},
      paint:{'fill-extrusion-color':['get','color'],'fill-extrusion-height':1.5,'fill-extrusion-opacity':.8}})
    m.addLayer({id:'borders',source:'rooms',type:'line',paint:{'line-color':style.getPropertyValue('--field').trim(),'line-width':2}})
    m.addLayer({id:'chosen',source:'rooms',type:'line',paint:{'line-color':style.getPropertyValue('--action').trim(),'line-width':5}})
    ready.value=true
    showFloor()
  })
  m.on('move',locateNames)
  m.on('click',e=>{
    if(!ready.value)return
    const hit=m.queryRenderedFeatures(e.point,{layers:[tilted.value?'volume':'zones']})[0]
    select(hit?.properties.floor===index.value?hit.properties.id:-1)
  })
  observer=new ResizeObserver(()=>{if(map===m){m.resize();fit()}})
  observer.observe(container)
}
async function open(file?:File){
  const id=++revision
  if(input.value)input.value.value=''
  busy.value=true
  error.value=''
  dispose()
  floors.value=[]
  try{
    const result=file?await readIndoorFile(file):indoorExample()
    if(id!==revision)return
    demo.value=!file
    index.value=Math.max(0,result.findIndex(f=>f.level===0))
    chosen.value=-1
    tilted.value=false
    floors.value=result
    await nextTick()
    if(id!==revision)return
    try{openMap()}catch{
      dispose()
      error.value='지도를 열 수 없습니다. 브라우저의 WebGL 2 지원을 확인하세요.'
    }
  }catch(e){
    if(id===revision)error.value=e instanceof Error?e.message:'실내 도면 파일을 확인하세요.'
  }finally{if(id===revision)busy.value=false}
}
onMounted(()=>close.value?.focus())
onBeforeUnmount(()=>{revision++;dispose()})
</script>

<template>
  <section class="indoor-view" role="region" aria-label="실내지도" @keydown.esc.stop.prevent="emit('close')">
    <div class="indoor-head">
      <h2><Layers3/>실내지도</h2>
      <button ref="close" aria-label="실내지도 닫기" title="실내지도 닫기" @click="emit('close')"><X/></button>
    </div>
    <div class="files">
      <input ref="input" type="file" hidden accept=".geojson,.json" aria-label="실내 GeoJSON 파일" @change="input?.files?.[0]&&open(input.files[0])">
      <button class="load" @click="input?.click()"><FileUp/>GeoJSON 열기</button>
      <button @click="open()">합성 예제</button>
      <span v-if="floor" role="status">{{demo?'합성 예제 · 가상 문화관':'내 파일'}} / {{floors.length}}개 층</span>
      <span v-else-if="busy" role="status">도면 확인 중</span>
    </div>
    <p v-if="error" role="alert">{{error}}</p>
    <div v-if="!floor" class="intro">
      <div>
        <Layers3 class="illustration" aria-hidden="true"/>
        <h3>층별 실내 도면 보기</h3>
        <p>공개되었거나 사용 권한이 있는 도면을 열어 주세요. 실제 건물과 무관한 3개 층을 살펴보려면 <strong>합성 예제</strong>를 선택하세요.</p>
        <dl>
          <dt>파일</dt><dd>WGS84 GeoJSON · Polygon, MultiPolygon</dd>
          <dt>층 정보</dt><dd>각 구역의 <code>level</code>에 숫자 하나를 입력하세요. 0은 1층, -1은 지하 1층입니다.</dd>
          <dt>선택 항목</dt><dd><code>name</code>은 구역명, <code>indoor</code>는 용도, <code>level:ref</code>는 층 이름입니다.</dd>
          <dt>한도</dt><dd>2MB, 80개 층, 1,000개 구역, 정점 5만 개</dd>
        </dl>
        <p>도면은 이 기기에서만 처리합니다. 건물 외곽선으로 내부를 추정하지 않습니다.</p>
      </div>
    </div>
    <template v-else>
      <div class="options">
        <select aria-label="실내 층 선택" v-model.number="index" :disabled="!ready" @change="showFloor">
          <option v-for="(f,i) in floors" :value="i" :key="f.level">{{f.title}}</option>
        </select>
        <select aria-label="실내 구역 선택" v-model.number="chosen" :disabled="!ready" @change="select(chosen,true)">
          <option :value="-1">전체 {{floor.rooms.length}}구역</option>
          <option v-for="(r,i) in floor.rooms" :key="i" :value="i">{{r.name}} · {{r.kind}}</option>
        </select>
        <button :disabled="!ready" :aria-pressed="tilted" @click="toggleTilt"><Box/>입체 보기</button>
      </div>
      <div class="drawing">
        <div ref="host" class="indoor-map" :data-ready="ready"></div>
        <div v-for="(t,i) in names" :key="i" class="room-name" aria-hidden="true" :style="{left:t.x+'px',top:t.y+'px'}">{{t.name}}</div>
        <div class="scale-tools">
          <button aria-label="실내지도 확대" title="확대" :disabled="!ready" @click="map?.zoomIn({duration:0})"><Plus/></button>
          <button aria-label="실내지도 축소" title="축소" :disabled="!ready" @click="map?.zoomOut({duration:0})"><Minus/></button>
          <button aria-label="층 전체 보기" title="층 전체 보기" :disabled="!ready" @click="select(-1,true)"><ScanSearch/></button>
        </div>
      </div>
      <div class="readout">
        <strong role="status">{{floor.title}} / {{room?room.name+' · '+room.kind:'구역을 선택하세요.'}}</strong>
        <span v-if="tilted">입체 높이는 표시용입니다.</span>
        <div class="key-list">
          <span v-for="(color,kind) in colors" :key="kind"><i :style="{background:'var('+color+')'}"></i>{{kind}}</span>
        </div>
      </div>
    </template>
    <div class="sources">
      <span>제공 시설만 조회 · 새 창</span>
      <a href="https://smap.seoul.go.kr/" target="_blank" rel="noopener noreferrer">서울 S-MAP<ExternalLink/></a>
      <a href="https://map.vworld.kr/map/maps.do" target="_blank" rel="noopener noreferrer">브이월드 실내지도<ExternalLink/></a>
    </div>
  </section>
</template>

<style scoped>
.indoor-view{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;overflow:auto;background:var(--paper);color:var(--ink);font:14px/1.5 var(--body)}
.indoor-head,.files,.options,.readout,.sources{display:flex;align-items:center;gap:8px;padding:8px 16px;flex-wrap:wrap}
.indoor-head{background:var(--scene-panel);color:var(--scene-white);justify-content:space-between}
.indoor-head h2{margin:0;display:flex;align-items:center;gap:8px}
.indoor-head button{padding:8px;color:var(--scene-white);background:transparent;border-color:var(--scene-edge)}
.indoor-head button:hover{background:var(--scene-over)}
.files,.options{border-bottom:1px solid var(--edge)}
.files .load{background:var(--action);color:var(--paper);border-color:var(--action)}
.files .load:hover{background:var(--primary)}
.files span{font-weight:600;margin-left:8px}
.intro{flex:1;display:grid;place-items:center;background:var(--surface);padding:24px 16px}
.intro>div{max-width:540px}
.intro .illustration{width:40px;height:40px;color:var(--action)}
h3{font-size:21px;margin:12px 0 8px}
p{margin:0;color:var(--secondary)}
p[role=alert]{color:var(--issue-new);padding:8px 16px}
dl{display:grid;grid-template-columns:auto 1fr;gap:12px 20px;padding:16px 0;margin:20px 0;border-block:1px solid var(--edge)}
dt{font-weight:600}
dd{font:inherit;margin:0}
code{font:13px var(--number);color:var(--action)}
.options select{margin:0;width:auto;flex:0 1 220px;font-size:14px}
.options select:first-child{flex-basis:136px}
.options button[aria-pressed=true]{color:var(--action);background:var(--selected);border-color:var(--action)}
.drawing{position:relative;flex:1;min-height:200px;background:var(--surface);overflow:hidden}
.indoor-map{position:absolute;inset:0}
.room-name{position:absolute;transform:translate(-50%,-50%);pointer-events:none;font-weight:600;color:var(--ink);font-size:12px;white-space:nowrap;text-overflow:ellipsis;max-width:72px;overflow:hidden}
.scale-tools{display:grid;gap:4px;position:absolute;right:12px;top:12px}
.scale-tools button{height:38px;width:38px;padding:0}
.readout{border-top:1px solid var(--edge);font-size:13px;gap:8px 16px}
.readout strong{overflow-wrap:anywhere}
.key-list{margin-left:auto;display:flex;gap:12px;flex-wrap:wrap}
.key-list span,.sources a{display:inline-flex;align-items:center;gap:4px}
.key-list i{height:12px;width:12px;border:1px solid var(--field)}
.sources{background:var(--surface);border-top:1px solid var(--edge);font-size:13px;gap:4px 16px}
.sources span{color:var(--secondary)}
.sources a{color:var(--action);min-height:32px}
.sources svg.lucide{width:14px;height:14px}
@media(max-width:600px){
  .indoor-head,.files,.options,.readout,.sources{padding:8px;gap:6px}
  .files button,.options button,.options select{padding:8px;min-height:40px;font-size:13px}
  .files span{margin-left:0;font-size:13px}
  .options select:first-child{flex:1 1 74px}
  .options select:last-of-type{flex:2 1 108px}
  .options button{gap:4px}
  .key-list{margin:0;gap:8px;font-size:12px}
  .sources span{width:100%}
  .sources a{font-size:12px}
  .intro{padding:16px}
  .scale-tools{right:8px;top:8px}
}
</style>
