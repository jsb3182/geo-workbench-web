<script setup lang="ts">
import {defineAsyncComponent,onMounted,onBeforeUnmount,ref,watch,computed,shallowRef} from 'vue'
import maplibre from 'maplibre-gl'
import DeviceLocation from './DeviceLocation.vue'
import ThemeLayers from './ThemeLayers.vue'
import {isTerrainRun,type TerrainMode} from '../terrain/terrain'
import type {ThemeCommand} from '../chat/themeCommand'
import {House,Plus,Minus,Compass,RotateCcw,RotateCw,Building2} from 'lucide-vue-next'
import type {Feature,Geometry} from 'geojson'
import {layerPainter,type Sheet} from '../snap/snapLayers'
import {drawStatistics} from './mapStatistics'
import {openGlobe,type Camera} from './globe'
import {demoScene,type FrameState} from '../scene/sceneRender'
import {regionView,places,type Flood} from '../scene/sceneTime'
import SceneClock from '../scene/SceneClock.vue'
import {seoul,center,style,collection,labels,xy,type XY} from '../../core/geo'

const props=defineProps<{features:Feature[],sheets?:Sheet[],statistics?:Feature[],mode:string,token:string,location?:XY,three:boolean,startStreet?:boolean}>()
const emit=defineEmits<{click:[p:XY],status:[p:XY,z:number],error:[text:string],flat:[],extent:[box:number[]],identify:[id:string],pickFace:[id:number]}>()
const StreetView=defineAsyncComponent(()=>import('../street/StreetView.vue'))
const street=ref<XY>()
const pickingStreet=ref(false)
const picked=ref<{automatic:boolean,dataset:string,overview?:boolean}>()
function compareCenter(){
  openStreet()
  picked.value={automatic:true,dataset:'integrated',overview:true}
}
function pickStreet(automatic:boolean,dataset:string){
  picked.value={automatic,dataset}
  pickingStreet.value=true
  street.value=undefined
}
const clock=ref<InstanceType<typeof SceneClock>>()
function globeClick(p:XY){
  if(pickingStreet.value){
    pickingStreet.value=false
    rainfall.value=false
    street.value=p
    return
  }
  if(!clock.value?.takePick()){emit('click',p);return}
  picked.value=undefined
  rainfall.value=true
  street.value=p
}
const rainfall=ref(['#flood','#rain'].includes(window.location.hash))
const standalone=ref(false),noWebGL=ref(false)
const terrainMode=ref<TerrainMode>()
function national(flood=false,mode?:TerrainMode){
  const survey=isTerrainRun(mode)?mode:undefined
  terrainMode.value=noWebGL.value&&!survey?undefined:mode
  standalone.value=true
  openStreet(flood)
  if(survey?.point)street.value=survey.point
  else if(!real())street.value=seoul
}
function closeStreet(){
  street.value=undefined
  standalone.value=false
  terrainMode.value=undefined
}
function openStreet(flood=false){
  picked.value=undefined
  pickingStreet.value=false
  rainfall.value=flood
  street.value=focus()??seoul
}
async function sampleTerrain(points:XY[]){
  if(!globe)throw Error('브이월드 지형을 사용할 수 없습니다.')
  return globe.sample(points)
}
const root=ref<HTMLElement>()
const ready=ref(false)
const host=ref<HTMLElement>()
const fillNote=ref(''),autoFill=ref(true)
const fillEnabled=computed(()=>autoFill.value&&!street.value&&!pickingStreet.value)
watch(fillEnabled,v=>globe?.automatic(v))
const loading=ref(false),buildings=ref(true),tilt=ref(52),angle=ref(0)
const real=()=>props.mode!=='예제'
const active=computed(()=>props.three&&real())
let globe:ReturnType<typeof openGlobe>|undefined
let animate:ReturnType<typeof demoScene>|undefined
const effectError=()=>emit('error','3D 시간 레이어를 표시하지 못했습니다. 지도 모드와 파일을 확인하세요.')
function frame(state?:FrameState){
  if(globe)globe.timeline(state)
  else animate?.(state)
}
function region(e:Event){
  const select=e.target as HTMLSelectElement
  const name=select.value as keyof typeof places
  if(!globe||!Object.hasOwn(places,name))return
  const {clientWidth:w,clientHeight:h}=map.getContainer()
  tilt.value=name==='전국'?0:52
  globe.fly(regionView(name,w,h))
  select.value=''
}
function originalStreet(p:XY){
  buildings.value=true
  tilt.value=56
  globe?.fly({center:p,zoom:17.5,bearing:0})
}
function streetTarget(p:XY){
  tilt.value=52
  globe?.fly({center:p,zoom:16,bearing:0})
}
function locate(data:Flood){
  fit(data.cells.map(({geometry})=>({type:'Feature',geometry,properties:{}})),17)
}
const label=computed(()=>active.value?'브이월드 3D':props.three?'입체 예제':'평면')
const report=(p:XY,z:number)=>emit('status',xy(p,4326,5186),z)
function camera():Camera{
  return {center:map.getCenter().toArray() as XY,zoom:map.getZoom(),bearing:map.getBearing()}
}
function applyCamera(c:Camera){
  map.jumpTo({...c,pitch:0})
  angle.value=c.bearing
  report(c.center,c.zoom)
}
function sync(){
  const v=props.three&&!real()
  if(map.getLayer('buildings'))map.setLayoutProperty('buildings','visibility',v&&buildings.value?'visible':'none')
  const pitch=v?tilt.value:0
  if(!active.value&&map.getPitch()!==pitch)map.jumpTo({pitch})
}
function stopGlobe(){
  loading.value=false
  if(!globe)return
  const prev=globe
  globe=undefined
  const c=prev.view()
  prev.close()
  applyCamera(c)
}
function startGlobe(){
  if(!active.value||!host.value)return
  loading.value=true
  const instance=openGlobe(host.value,props.token,{
    camera:camera(),mode:props.mode,buildings:buildings.value,tilt:tilt.value,
    click:globeClick,move:p=>report(p,globe?.view().zoom??map.getZoom()),
    changed:c=>{angle.value=c.bearing;report(c.center,c.zoom)},
    fillNotice:note=>{fillNote.value=note},
    effectError,ready:()=>{loading.value=false;ready.value=true},
    fail:()=>{
      if(globe!==instance)return
      if(street.value)standalone.value=true
      stopGlobe()
      emit('flat')
      emit('error','브이월드 3D 연결이 끊겼습니다. 전국 지형에서 거리와 침수 실험을 열 수 있습니다.')
    }
  })
  globe=instance
  globe.automatic(fillEnabled.value)
  globe.draw(props.features,props.location)
  if(deviceMarker)globe.device(deviceMarker.getLngLat().toArray() as XY)
}
function navigate(delta:number,rotation?:number){
  const c=globe?.view()??camera()
  const next={...c,zoom:Math.max(4,Math.min(21,c.zoom+delta)),bearing:rotation===undefined?c.bearing:rotation===0?0:c.bearing+rotation}
  if(globe)globe.fly(next)
  else map.easeTo({...next,duration:220})
}
watch(buildings,on=>{globe?.building(on);sync()})
watch(tilt,v=>{globe?.tilt(v);sync()})
let map:maplibre.Map
const themeMap=shallowRef<maplibre.Map>()
const themeLayers=ref<InstanceType<typeof ThemeLayers>>()
function applyTheme(cmd:ThemeCommand):string{
  if(!themeLayers.value||!real()||props.three)throw Error('실제 2D 지도를 연 뒤 지적도·주제도를 요청하세요.')
  return themeLayers.value.applyTheme(cmd)
}
let pin:maplibre.Marker|undefined
const deviceControl=ref<InstanceType<typeof DeviceLocation>>()
let deviceMarker:maplibre.Marker|undefined
let accuracyScale=0
function resizeAccuracy(){
  if(!deviceMarker)return
  const diameter=accuracyScale*2**map.getZoom()
  // 크게 확대해 오차 원이 화면 밖으로 나가면 표시를 생략한다.
  deviceMarker.getElement().style.setProperty('--uncertainty',diameter<=4096?diameter+'px':'0px')
}
function showDevice(fix?:{point:XY,accuracy:number}){
  deviceMarker?.remove()
  deviceMarker=undefined
  globe?.device(fix?.point)
  if(!fix)return
  const {point,accuracy}=fix
  const dot=document.createElement('div')
  dot.className='device-position'
  dot.setAttribute('aria-label','조회한 내 위치')
  dot.setAttribute('role','img')
  deviceMarker=new maplibre.Marker({element:dot}).setLngLat(point).addTo(map)
  dot.removeAttribute('tabindex')
  // MapLibre의 세계 너비는 확대 단계 0에서 512픽셀이다.
  accuracyScale=1024*accuracy*maplibre.MercatorCoordinate.fromLngLat(point).meterInMercatorCoordinateUnits()
  const size=Math.min(map.getContainer().clientWidth,map.getContainer().clientHeight)
  const zoom=Math.max(4,Math.min(16.5,Math.log2(Math.max(100,size*.55)/accuracyScale)))
  map.jumpTo({center:point,zoom})
  resizeAccuracy()
  globe?.fly({center:point,zoom,bearing:globe.view().bearing})
}
function requestPosition(){deviceControl.value?.locate()}
let tags:maplibre.Marker[]=[]
// 작업 패널 너비가 바뀔 때 지도 경계에 잘린 예제 지명을 감춘다.
const tagVisibility=new IntersectionObserver(entries=>{
  for(const e of entries)(e.target as HTMLElement).style.visibility=e.intersectionRatio>=.999?'visible':'hidden'
},{threshold:.999})
let numbers:maplibre.Marker[]=[]
function showOverlays(rows:Feature[]){
  drawStatistics(map,rows)
  let i=0
  for(const {geometry,properties:p} of rows){
    if(p?.role!=='cell'||geometry.type!=='Polygon')continue
    const [[w,s],,[e,n]]=geometry.coordinates[0]
    const at:XY=[(w+e)/2,(s+n)/2]
    if(!numbers[i]){
      const element=document.createElement('span')
      element.className='grid-count'
      numbers.push(new maplibre.Marker({element}).setLngLat(at).addTo(map))
      element.removeAttribute('tabindex')
      element.setAttribute('aria-hidden','true')
    }
    numbers[i].setLngLat(at).getElement().textContent=String(p.count)
    i++
  }
  for(const marker of numbers.splice(i))marker.remove()
}
let paint:ReturnType<typeof layerPainter>
watch(()=>props.sheets,sheets=>paint?.(sheets||[]))
let observer:ResizeObserver
function draw(){
  if(active.value&&globe)return
  if(!map?.getSource('demo')&&!map?.getSource('base'))return
  const data=collection(props.features)
  if(map.getSource('result'))(map.getSource('result') as maplibre.GeoJSONSource).setData(data)
  else{
    map.addSource('result',{type:'geojson',data,maxzoom:21,tolerance:0})
    const color:any=['match',['get','status'],'before','#d63d4a','after','#008a1e','reference','#6b7b90','#135ad7']
    map.addLayer({id:'fill',type:'fill',source:'result',filter:['==','$type','Polygon'],paint:{'fill-color':color,'fill-opacity':0.26}})
    map.addLayer({id:'route-border',type:'line',source:'result',filter:['==','analysisLine',true],paint:{'line-color':'#fff','line-width':7}})
    map.addLayer({id:'lines',type:'line',source:'result',paint:{'line-color':color,'line-width':['case',['==',['get','analysisLine'],true],4,2.5]}})
    map.addLayer({id:'points',type:'circle',source:'result',filter:['==','$type','Point'],paint:{'circle-color':['case',['==',['get','status'],'after'],'#008a1e',['match',['get','terminal'],'start','#007548','end','#c82828','#1257c7']],'circle-radius':['case',['has','terminal'],8,6],'circle-stroke-width':2,'circle-stroke-color':'white'}})
  }
  showOverlays(props.statistics||[])
  paint(props.sheets||[])
  tagVisibility.disconnect()
  tags.forEach(t=>t.remove())
  tags=[]
  if(props.mode==='예제')for(const [title,p,c] of labels){
    const element=document.createElement('span')
    element.className='label '+c
    element.textContent=title
    tags.push(new maplibre.Marker({element}).setLngLat(p).addTo(map))
    element.removeAttribute('tabindex')
    element.setAttribute('role','presentation')
    tagVisibility.observe(element)
  }
  ready.value=true
  sync()
}
function fit(rows:Feature[],zoom=19){
  if(!map || !rows.length)return
  const bounds=new maplibre.LngLatBounds()
  function add(coords:any){ if(typeof coords[0]==='number')bounds.extend(coords as XY);else coords.forEach(add) }
  function extend(g:Geometry){ if(g.type==='GeometryCollection')g.geometries.forEach(extend);else add(g.coordinates) }
  rows.forEach(f=>extend(f.geometry))
  if(!bounds.isEmpty()){
    const route=rows.some(f=>f.properties?.analysisLine)
    const padding=route&&map.getContainer().clientHeight>360?{top:128,right:64,bottom:56,left:48}:54
    // 패널을 닫은 직후에도 새 지도 크기를 기준으로 전체 범위를 계산한다.
    map.resize()
    map.fitBounds(bounds,{padding,maxZoom:zoom,duration:0})
    globe?.fly(camera())
    sync()
  }
}
function bbox(){if(!map)return [];if(globe)applyCamera(globe.view());const b=map.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]}
function home(){
  if(!map)return
  map.jumpTo({center:real()?seoul:center,zoom:real()?16:16.65,bearing:0})
  globe?.fly(camera())
  sync()
}
function focus(){return globe?.view().center??(map?camera().center:undefined)}
function wider(){if(map)map.easeTo({zoom:Math.max(6,Math.min(12,map.getZoom()-1)),duration:260})}
defineExpose({fit,bbox,home,focus,wider,requestPosition,applyTheme,national})
onMounted(()=>{
  try{
    map=new maplibre.Map({container:root.value!,style:style(props.mode,props.token),attributionControl:false,center:real()?seoul:center,zoom:real()?16:16.65,maxPitch:70,maxZoom:22})
  }catch(e){
    // 3D 가속 없이도 전국 위치 선택과 2D 지형 분석은 열 수 있다.
    if(!/webgl/i.test(String(e))&&document.createElement('canvas').getContext('webgl2'))throw e
    noWebGL.value=true
    if(location.hash==='#terrain')national()
    return
  }
  if(real()&&window.location.hash==='#3d'){
    tilt.value=0
    const {clientWidth:w,clientHeight:h}=root.value!
    map.jumpTo(regionView('전국',w,h))
  }
  themeMap.value=map
  animate=demoScene(map)
  paint=layerPainter(map)
  map.addControl(new maplibre.ScaleControl({unit:'metric'}),'bottom-left')
  report(camera().center,map.getZoom())
  const hash=window.location.hash
  if(['#terrain','#rain'].includes(hash)||(!real()&&location.hostname==='geo-workbench-33r.pages.dev'&&['#street','#flood'].includes(hash)))national(rainfall.value)
  else if(props.startStreet||['#street','#flood'].includes(hash))street.value=camera().center
  map.on('style.load',draw)
  map.on('rotate',()=>{if(!globe)angle.value=map.getBearing()})
  const publish=()=>{if(!props.three)emit('extent',bbox())}
  map.on('load',()=>{draw();publish()})
  map.on('moveend',publish)
  map.on('resize',publish)
  watch(()=>props.three,v=>{if(!v)publish()})
  map.on('error',()=>{if(props.mode!=='예제')emit('error','지도 타일을 읽지 못했습니다. 브이월드 인증키와 허용 도메인을 확인하세요.')})
  map.on('click',e=>{
    const target=props.sheets?.find(s=>s.pickable&&s.shown&&s.transparency<100)
    if(target&&map.getLayer('sheet-'+target.index)){
      const hit=map.queryRenderedFeatures(e.point,{layers:['sheet-'+target.index]})[0]
      if(typeof hit?.id==='number'){emit('pickFace',hit.id);return}
    }
    if(!props.three&&map.getLayer('stat-points')){
      const hit=map.queryRenderedFeatures(e.point,{layers:['stat-points','stat-polygon','stat-edge']})[0]
      if(hit?.properties?.id){emit('identify',hit.properties.id);return}
    }
    emit('click',e.lngLat.toArray() as XY)
  })
  map.on('mousemove',e=>emit('status',xy(e.lngLat.toArray(),4326,5186),map.getZoom()))
  map.on('zoom',resizeAccuracy)
  map.on('zoomend',()=>{
    if(globe)return
    emit('status',xy(map.getCenter().toArray(),4326,5186),map.getZoom())
    for(const tag of tags)tag.getElement().hidden=map.getZoom()<15.7
  })
  observer=new ResizeObserver(()=>map.resize())
  observer.observe(root.value!)
})
watch(()=>props.statistics,rows=>{if(map)showOverlays(rows||[])})
watch(()=>props.features,()=>{draw();globe?.draw(props.features,props.location)})
watch(()=>[props.mode,props.token,props.three] as const,([m,k],[old,prior,was3D])=>{
  if(!map)return
  if(!active.value||k!==prior){pickingStreet.value=false;picked.value=undefined}
  const crossing=(old==='예제')!==(m==='예제')
  if(globe&&(!active.value||k!==prior))stopGlobe()
  if(crossing){
    animate?.()
    home()
  }
  if(!active.value&&(m!==old||k!==prior||was3D&&old!=='예제')){
    ready.value=false
    tagVisibility.disconnect()
    tags.forEach(t=>t.remove());tags=[]
    map.setStyle(style(m,k),{diff:false})
  }
  sync()
  if(active.value&&!globe)startGlobe()
  else if(globe&&m!==old)globe.layer(m)
})
watch(()=>props.location,p=>{
  if(!map)return
  globe?.draw(props.features,p)
  pin?.remove()
  if(p)pin=new maplibre.Marker({color:'#135ad7'}).setLngLat(p).addTo(map)
})
onBeforeUnmount(()=>{animate=undefined;tagVisibility.disconnect();observer?.disconnect();deviceMarker?.remove();stopGlobe();map?.remove()})
</script>
<template>
  <div class="map" ref="root" :data-ready="ready&&!loading" :data-selection="sheets?.find(s=>s.rows.length&&s.shown&&s.transparency<100&&s.selected)?.selected?.length||0" :data-view="label" aria-label="공간정보 지도" :aria-hidden="active" :inert="active"></div>
  <ThemeLayers ref="themeLayers" v-if="themeMap&&real()" :view="themeMap" :token="token" :active="!three"/>
  <div ref="host" v-show="active" class="globe-host"></div>
  <div v-if="loading" class="map-loading" role="status">브이월드 3D 지형 로딩 중…</div>
  <div v-if="noWebGL" class="no-webgl" role="status">
    <span>기본 지도를 열려면 WebGL이 필요합니다.</span>
    <button @click="national()">전국 지형 선택</button>
  </div>
  <div v-else class="controls" :class="{turn:three}">
    <button aria-label="북쪽 정렬" title="북쪽 정렬" @click="navigate(0,0)"><Compass :style="{transform:'rotate('+(-angle)+'deg)'}"/></button>
    <button aria-label="확대" title="확대" @click="navigate(1)"><Plus/></button>
    <button aria-label="축소" title="축소" @click="navigate(-1)"><Minus/></button>
    <button :aria-label="real()?'서울시청으로':'예제 위치로'" :title="real()?'서울시청으로':'예제 위치로'" @click="home"><House/></button>
    <DeviceLocation ref="deviceControl" :three="three" @position="showDevice"/>
    <template v-if="three">
      <button aria-label="왼쪽 회전" title="왼쪽 30도 회전" @click="navigate(0,-30)"><RotateCcw/></button>
      <button aria-label="오른쪽 회전" title="오른쪽 30도 회전" @click="navigate(0,30)"><RotateCw/></button>
    </template>
  </div>
  <button v-if="pickingStreet" class="street-pick" @click="openStreet()">거리 중심을 지도에서 누르세요 · 선택 취소</button>
  <StreetView v-if="(three||standalone)&&street" :standalone="standalone" :terrain-mode="terrainMode" :picked="picked" @pick="pickStreet" :center="street" :token="token" :real="active" :flood="rainfall" :terrain="sampleTerrain" :terrain-ready="ready&&!loading" @target="streetTarget" @original="originalStreet" @close="closeStreet"/>
  <SceneClock ref="clock" v-show="!pickingStreet" v-if="three&&ready&&!loading" :key="String(active)" :real="active" :suspended="!!street||pickingStreet" @frame="frame" @locate="locate" @simulate="openStreet(true)"/>
  <div v-if="three&&!noWebGL" class="scene-tools" aria-label="3D 보기 설정">
    <select v-if="active" aria-label="전국 주요 시점" class="region" :disabled="loading" @change="region">
      <option value="" disabled selected>지역 이동</option>
      <option v-for="(_,name) in places" :key="name" :value="name">{{name}}</option>
    </select>
    <button :aria-pressed="buildings" @click="buildings=!buildings"><Building2/>건물</button>
    <button v-if="active" :disabled="loading||!ready" title="화면 중심 320m 구역을 공개 건물과 대조해 3D 전경으로 열기" @click="compareCenter">건물 보완</button>
    <button aria-label="거리 상세 열기" :disabled="loading||!ready" @click="openStreet()">거리 상세</button>
    <div v-if="active&&buildings&&!loading&&!street&&!pickingStreet&&(fillNote||!autoFill)" class="globe-fill">
      <button :aria-pressed="autoFill" aria-label="누락 건물 자동 보완" title="중심 320m에서 지면만 보이는 공개 외곽을 채웁니다. 높이는 추정값을 포함합니다." @click="autoFill=!autoFill">
        {{autoFill?fillNote:'자동 보완 꺼짐'}}
      </button>
      <a v-if="autoFill" href="./guides/spatial-analysis/#globe-fill" target="_blank" rel="noopener noreferrer">Overture · © OSM · GBHM</a>
    </div>
    <label>기울기<input aria-label="기울기" v-model.number="tilt" type="range" min="0" max="68" step="1"><span>{{tilt}}°</span></label>
  </div>
</template>

<style scoped src="../../design/components/map/MapView.css"></style>
