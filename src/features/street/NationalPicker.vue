<script setup lang="ts">
import {computed,defineAsyncComponent,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Building2,ChartNoAxesCombined,CloudRain,Mountain,MapPin,Minus,Plus} from 'lucide-vue-next'
import type {TerrainMode} from '../terrain/terrain'
import type {XY} from '../../core/geo'
import {places} from '../scene/sceneTime'
import {overview} from './nationalTiles'

const props=defineProps<{center:XY,terrainMode?:TerrainMode,busy:boolean,flood:boolean}>()
const emit=defineEmits<{load:[point:XY,simulation:boolean,official:boolean]}>()
import {tabs,type Tab,type Action} from '../site/ask'
const isSite=(m:TerrainMode):m is Tab|Action=>typeof m==='object'?'tab' in m:tabs.some(t=>m===t)
const SitePanel=defineAsyncComponent(()=>import('../site/SitePanel.vue'))
const TerrainPanel=defineAsyncComponent(()=>import('../terrain/TerrainPanel.vue'))
const official=ref(false)
const lon=ref<number|''>(props.center[0]),lat=ref<number|''>(props.center[1])
const point=computed<XY|undefined>(()=>{
  const x=lon.value,y=lat.value
  if(typeof x==='number'&&typeof y==='number'&&x>=124&&x<132.5&&y>=32&&y<40)return [x,y]
})
const analysis=ref(point.value?props.terrainMode:undefined)
const names=Object.keys(places).filter(name=>name!=='전국') as (keyof typeof places)[]
const region=computed(()=>names.find(name=>places[name][0]===lon.value&&places[name][1]===lat.value)??'')
function choose(event:Event){
  const name=names.find(n=>n===(event.target as HTMLSelectElement).value)
  if(name&&!props.busy)select(places[name])
}
function select([x,y]:XY){lon.value=x;lat.value=y}
function load(simulation:boolean){
  if(!props.busy&&point.value)emit('load',[...point.value],simulation,official.value)
}

const map=ref<HTMLCanvasElement>()
const state=ref<'loading'|'ready'|'error'>('loading')
const zoom=ref(1)
const cities=[
  ['서울','서울 시청'],['강릉','강원 강릉'],['울릉도','경북 울릉 도동'],['대전','대전 시청'],
  ['대구','대구 동성로'],['광주','광주 시청'],['부산','부산 해운대'],['제주','제주 제주시']
] as const
const sea='#bfdfee'
const tiles=document.createElement('canvas')
tiles.width=850;tiles.height=800
// 전국 개요도에서 북서쪽의 빛을 가정해 음영을 입힌다. 상세 지형 계산과 독립적인 화면용 색이다.
function relief(dem:Int16Array){
  const {width:w,height:h}=tiles
  const ctx=tiles.getContext('2d')
  if(!ctx||dem.length!==w*h)throw Error('전국 지형도 자료를 확인하세요.')
  const pixels=ctx.createImageData(w,h),rgba=pixels.data
  for(let i=0;i<dem.length;i++){
    const z=dem[i]
    if(z<=0)continue
    const dx=dem[(i+1)%w?i+1:i]-dem[i%w?i-1:i]
    const dy=dem[i+w<dem.length?i+w:i]-dem[i>=w?i-w:i]
    const shade=52*Math.tanh((dx+dy)/420)
    const green=Math.min(1,z/320),sand=Math.min(1,Math.max(0,z-320)/780)
    rgba[i*4]=219-88*green+100*sand+shade
    rgba[i*4+1]=231-48*green+23*sand+shade
    rgba[i*4+2]=186-42*green+11*sand+shade
    rgba[i*4+3]=255
  }
  ctx.putImageData(pixels,0,0)
}

// 경도 한 도의 길이를 북위 36도 기준으로 보정한다. 화면 표시와 클릭에 같은 축척을 쓴다.
function viewport(){
  const {width,height}=map.value!.getBoundingClientRect()
  const edge=point.value&&(Math.abs(point.value[1]-35.95)>3.1||Math.abs(point.value[0]-128)>4)
  const [x,y]=zoom.value>1&&point.value?point.value:edge?[128.25,36]:[128,35.95]
  const sy=Math.min(width/(edge?7.6:6.85),height/(edge?8.8:6.65))*zoom.value,sx=sy*Math.cos(Math.PI/5)
  return {width,height,sx,sy,left:width/2-(x-124)*sx,top:height/2-(40-y)*sy}
}
function pick(event:MouseEvent){
  if(props.busy||!map.value||state.value!=='ready')return
  const {sx,sy,left,top}=viewport()
  const x=124+(event.offsetX-left)/sx,y=40-(event.offsetY-top)/sy
  if(x>=124&&x<132.5&&y>=32&&y<40)select([+x.toFixed(6),+y.toFixed(6)])
}
function draw(){
  const canvas=map.value,ctx=canvas?.getContext('2d')
  if(!canvas||!ctx||state.value!=='ready')return
  const {width,height,sx,sy,left,top}=viewport()
  const ratio=Math.min(2,window.devicePixelRatio)
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio)
  ctx.scale(ratio,ratio)
  ctx.fillStyle=sea;ctx.fillRect(0,0,width,height)
  ctx.drawImage(tiles,left,top,8.5*sx,8*sy)
  const pixel=([x,y]:XY):XY=>[left+(x-124)*sx,top+(40-y)*sy]
  ctx.lineWidth=1;ctx.strokeStyle='rgba(37,83,107,.12)'
  ctx.beginPath()
  for(let i=0;i<=8;i++){
    ctx.moveTo(left+i*sx,0);ctx.lineTo(left+i*sx,height)
    ctx.moveTo(0,top+i*sy);ctx.lineTo(width,top+i*sy)
  }
  ctx.stroke()
  const dot=(x:number,y:number,r:number,color:string)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()
  }
  const pin=point.value&&pixel(point.value)
  const navy='#102e54',paper='#fff'
  ctx.font='700 '+(width<480?'12':'14')+'px "Pretendard GOV Variable", sans-serif'
  ctx.textBaseline='middle';ctx.lineJoin='round'
  for(const [label,name] of cities){
    const [x,y]=pixel(places[name])
    if(x<0||y<0||x>width||y>height)continue
    const gap=pin&&Math.hypot(pin[0]-x,pin[1]-y)<17?16:8
    const dir=x+gap+ctx.measureText(label).width>width-6?-1:1
    ctx.textAlign=dir===1?'left':'right'
    dot(x,y,4,paper);dot(x,y,2.6,navy)
    ctx.lineWidth=3;ctx.strokeStyle=paper
    ctx.strokeText(label,x+dir*gap,y);ctx.fillText(label,x+dir*gap,y)
  }
  if(pin){
    const [x,y]=pin
    dot(x,y,11,navy);dot(x,y,9,paper);dot(x,y,7,'#0b50d0');dot(x,y,2.5,paper)
  }
  const km=100/zoom.value,length=km*sy/111.2
  ctx.textAlign='left';ctx.fillStyle=navy;ctx.font='600 12px "Pretendard GOV Variable", sans-serif'
  ctx.fillText('약 '+km+' km',16,height-26)
  ctx.fillRect(16,height-16,length,2);ctx.fillRect(16,height-19,2,4);ctx.fillRect(16+length,height-19,2,5)
}
const controller=new AbortController()
const resize=new ResizeObserver(draw)
watch([point,zoom],draw)
onMounted(async()=>{
  resize.observe(map.value!)
  try{
    const data=await overview(controller.signal)
    if(controller.signal.aborted)return
    relief(data)
    state.value='ready';draw()
  }catch{if(!controller.signal.aborted)state.value='error'}
})
onBeforeUnmount(()=>{resize.disconnect();controller.abort()})
</script>
<template>
  <SitePanel v-if="analysis&&point&&isSite(analysis)" :at="point" :initial="analysis" @back="analysis=undefined"/>
  <TerrainPanel v-else-if="analysis&&point" :center="point" :mode="analysis" @back="analysis=undefined"/>
  <div v-show="!analysis" class="national-picker">
    <div class="atlas">
      <canvas ref="map" role="img" aria-label="전국 지형도" :class="{active:state==='ready'&&!busy}" @click="pick">
        지형도 대신 시도 및 섬을 선택하거나 경도와 위도를 입력할 수 있습니다.
      </canvas>
      <div v-if="state==='ready'" class="zoom" role="group" aria-label="지형도 배율">
        <button aria-label="선택 위치 확대" :disabled="busy||!point||zoom===8" @click="zoom*=2"><Plus/></button>
        <button aria-label="지형도 축소" :disabled="busy||zoom===1" @click="zoom/=2"><Minus/></button>
        <button :disabled="busy||zoom===1" @click="zoom=1">전국</button>
      </div>
      <p v-else role="status">{{state==='error'?'지형도를 열지 못했습니다. 지역을 선택하거나 좌표를 입력하세요.':'전국 지형도를 불러오는 중입니다.'}}</p>
    </div>
    <div class="atlas-fields">
      <h2><MapPin/>분석 위치</h2>
      <p>지도를 누르거나 지역을 고르세요. 고도와 경사는 최대 12 km 폭으로, 3D 거리와 침수는 320 m 폭으로 분석합니다.</p>
      <label>시도 및 섬 선택
        <select :value="region" :disabled="busy" @change="choose" aria-label="시도 및 섬 선택">
          <option disabled value="">지도 또는 좌표로 지정</option>
          <option v-for="name in names" :key="name" :value="name">{{name}}</option>
        </select>
      </label>
      <div class="coords" role="group" aria-label="WGS84 좌표">
        <label>경도 <input v-model.number="lon" aria-label="경도" type="number" step="any" min="124" max="132.5" :disabled="busy" required></label>
        <label>위도 <input v-model.number="lat" aria-label="위도" type="number" step="any" min="32" max="40" :disabled="busy" required></label>
      </div>
      <p v-if="!point" role="alert">경도는 124° 이상 132.5° 미만, 위도는 32° 이상 40° 미만으로 입력하세요.</p>
      <small v-else>WGS84 경위도 · 십진수 단위</small>
      <button class="terrain-open" :disabled="busy||!point" @click="analysis='elevation'"><ChartNoAxesCombined/>고도·경사·단면 분석</button>
      <button class="terrain-open" :disabled="busy||!point" @click="analysis='relief'"><Mountain/>3D 지형·등고선</button>
      <button class="terrain-open" :disabled="busy||!point" @click="analysis='조망'"><Building2/>부지 비교 분석</button>
      <div class="official-option">
        <label><input type="checkbox" :disabled="busy" v-model="official" aria-describedby="official-note">국토부 건물로 보완</label>
        <p id="official-note">선택하면 3D 거리·침수 실험을 시작할 때 주변 범위를 브이월드로 보내 통합건물·도로명주소 건물과 대조합니다. 연결이 안 되면 기본 자료를 사용합니다.</p>
      </div>
      <div class="actions">
        <button :class="{primary:!flood}" :disabled="busy||!point" @click="load(false)"><Building2/>3D 거리 보기</button>
        <button :class="{primary:flood}" :disabled="busy||!point" @click="load(true)"><CloudRain/>침수 실험</button>
      </div>
      <p v-if="busy" role="status">선택한 지형과 건물을 불러오는 중입니다.</p>
      <div class="atlas-notes">
        <p>약 30m 간격의 지형을 보간해 표시합니다. 건물은 공개 외곽을 사용하며 높이가 없으면 층수 또는 위성 자료로 추정합니다. 창문과 지붕은 가상이며 일부 건물이 빠질 수 있습니다. 침수 실험은 재난 예보나 대피 판단에 쓰지 마세요.</p>
        <a v-if="state==='error'" href="https://geo-workbench-33r.pages.dev/#terrain" target="_blank" rel="noopener noreferrer">운영 사이트에서 열기 · </a>
        <a href="guides/spatial-analysis/#terrain-profile" target="_blank" rel="noopener noreferrer">이용 안내</a> ·
        <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">지형 Mapzen</a>
        · <a href="guides/spatial-analysis/#copernicus" target="_blank" rel="noopener noreferrer">Copernicus</a>
        · <a href="guides/spatial-analysis/#building-evidence" target="_blank" rel="noopener noreferrer">Overture · GBHM</a>
        · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
      </div>
    </div>
  </div>
</template>
<style scoped src="../../design/components/street/NationalPicker.css"></style>
