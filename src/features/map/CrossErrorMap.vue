<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {LocateFixed,Minus,Plus,X} from 'lucide-vue-next'
import {xy,type XY} from '../../core/geo'
import type {createRoadClient} from '../roads/roadClient'
import type {CrossReport} from './distanceCross'

const props=defineProps<{report:CrossReport,roads:ReturnType<typeof createRoadClient>}>()
const emit=defineEmits<{select:[number],close:[]}>()
const panel=ref<HTMLElement>(),surface=ref<HTMLElement>()
const selected=ref(0)
const width=ref(320),height=ref(216)
// 모든 위치를 국내 중부원점 평면에 투영하고 화면의 위쪽을 북쪽으로 둔다.
function project(p:XY){
  const [x,y]=xy(p,4326,5186)
  return {x,y:-y}
}
const places=props.report.rows.flatMap(row=>row.status!=='일치'&&row.point?[{...row,point:row.point,...project(row.point)}]:[])
const origin=props.report.origin&&project(props.report.origin.point)
const picked=computed(()=>places.find(p=>p.number===selected.value))
const view=ref({x:0,y:0,scale:1})
const left=computed(()=>view.value.x-width.value*view.value.scale/2)
const top=computed(()=>view.value.y-height.value*view.value.scale/2)
const frame=computed(()=>[left.value,top.value,width.value*view.value.scale,height.value*view.value.scale].join(' '))
const unit=computed(()=>{
  const min=48*view.value.scale
  const step=10**Math.floor(Math.log10(min))
  return min<=step*2?step*2:min<=step*5?step*5:step*10
})
const grid=computed(()=>({
  backgroundSize:unit.value/view.value.scale+'px '+unit.value/view.value.scale+'px',
  backgroundPosition:-(left.value%unit.value)/view.value.scale+'px '+-(top.value%unit.value)/view.value.scale+'px'
}))
function position(p:{x:number,y:number}){
  const x=(p.x-left.value)/view.value.scale,y=(p.y-top.value)/view.value.scale
  return {left:x+'px',top:y+'px',display:x<0||y<0||x>width.value||y>height.value?'none':undefined}
}
function fit(){
  const points=origin?[...places,origin]:places
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y)
  const minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys)
  view.value={x:(minX+maxX)/2,y:(minY+maxY)/2,
    scale:Math.max(2,(maxX-minX)/Math.max(1,width.value-88),(maxY-minY)/Math.max(1,height.value-88))}
}
function zoom(factor:number){
  view.value.scale=Math.min(12000,Math.max(.125,view.value.scale*factor))
}
let drag:{x:number,y:number,id:number}|undefined
function start(e:PointerEvent){
  if(e.button!==0)return
  surface.value!.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,id:e.pointerId}
}
function pan(e:PointerEvent){
  if(!drag||drag.id!==e.pointerId)return
  view.value.x+=(drag.x-e.clientX)*view.value.scale
  view.value.y+=(drag.y-e.clientY)*view.value.scale
  drag.x=e.clientX
  drag.y=e.clientY
}
function key(e:KeyboardEvent){
  const amount=48*view.value.scale
  if(e.key==='ArrowUp')view.value.y-=amount
  else if(e.key==='ArrowDown')view.value.y+=amount
  else if(e.key==='ArrowRight')view.value.x+=amount
  else if(e.key==='ArrowLeft')view.value.x-=amount
  else return
  e.preventDefault()
}

const path=shallowRef(''),status=ref(''),busy=ref(false)
let pending:AbortController|undefined
function clearRoads(){
  pending?.abort()
  pending=undefined
  path.value=status.value=''
  busy.value=false
}
function locate(number:number){
  if(number!==selected.value)clearRoads()
  selected.value=number
  emit('select',number)
  const p=picked.value
  if(p)view.value={x:p.x,y:p.y,scale:Math.max(1.6,720/width.value)}
  else fit()
  nextTick(()=>{
    panel.value?.focus({preventScroll:true})
    panel.value?.scrollIntoView({block:'nearest'})
  })
}
defineExpose({locate})
function vertex(p:XY){
  const {x,y}=project(p)
  return x.toFixed(2)+' '+y.toFixed(2)
}
async function roads(){
  const place=picked.value
  if(!place)return
  if(pending||path.value){clearRoads();return}
  const controller=pending=new AbortController()
  const {signal}=controller
  busy.value=true
  status.value='주변 도로 준비 중'
  try{
    const lines=await props.roads.nearby(place.point,signal,msg=>{if(!signal.aborted)status.value=msg})
    if(signal.aborted)return
    path.value=lines.map(([a,b])=>'M'+vertex(a)+'L'+vertex(b)).join('')
    status.value=lines.length?'':'선택한 위치 주변에 표시할 도로가 없습니다.'
  }catch{
    if(!signal.aborted)status.value='도로망을 열지 못했습니다. 위치는 좌표 지도에서 확인할 수 있습니다.'
  }finally{
    if(pending===controller){pending=undefined;busy.value=false}
  }
}
let observer:ResizeObserver|undefined
function measure(){
  if(!surface.value)return
  width.value=surface.value.clientWidth
  height.value=surface.value.clientHeight
  if(!selected.value)fit()
}
onMounted(()=>{
  measure()
  observer=new ResizeObserver(measure)
  observer.observe(surface.value!)
})
onBeforeUnmount(()=>{
  observer?.disconnect()
  clearRoads()
})
</script>

<template>
  <section class="error-map" aria-label="교차 검수 오류 지도" ref="panel" tabindex="-1">
    <div class="bar">
      <strong>오류 지도</strong>
      <button type="button" aria-label="오류 전체 보기" @click="locate(0)">전체 보기</button>
      <button type="button" aria-label="선택 위치로 이동" :disabled="!picked" @click="locate(selected)"><LocateFixed/></button>
      <button type="button" aria-label="오류 지도 축소" @click="zoom(2)"><Minus/></button>
      <button type="button" aria-label="오류 지도 확대" @click="zoom(.5)"><Plus/></button>
      <button type="button" aria-label="오류 지도 닫기" @click="emit('close')"><X/></button>
    </div>
    <div class="surface" :style="grid" tabindex="0" role="group" aria-label="좌표 지도, 방향키로 이동" ref="surface"
      @keydown.self="key" @pointerdown="start" @pointermove="pan" @lostpointercapture="drag=undefined">
      <svg :viewBox="frame" aria-hidden="true" preserveAspectRatio="none">
        <path v-if="path" class="roads" :d="path" vector-effect="non-scaling-stroke"/>
        <circle v-if="picked" :cx="picked.x" :cy="picked.y" r="100" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="north">↑ 북</span>
      <span class="scale" :style="{width:unit/view.scale+'px'}">{{unit>=1000?unit/1000+' km':unit+' m'}}</span>
      <span class="pin origin" v-if="origin" :style="position(origin)" :title="'출발지 · '+report.start">출</span>
      <button v-for="p in places" :key="p.number" :style="position(p)" :aria-pressed="selected===p.number"
        class="pin" type="button" :data-status="p.status" :aria-label="p.number+'번 오류 위치 '+p.name"
        :title="p.status+' · '+p.name" @pointerdown.stop @click="locate(p.number)">{{p.number}}</button>
    </div>
    <div class="detail" aria-live="polite">
      <div v-if="picked">
        <strong>{{picked.status}} · {{picked.number}}번 {{picked.name}}</strong>
        <small>{{picked.pointSource}} · 경도 {{picked.point[0].toFixed(6)}} · 위도 {{picked.point[1].toFixed(6)}}</small>
      </div>
      <p v-else>오류 {{places.length}}곳{{origin?' · 출발지 표시 ‘출’':''}} · 번호나 목록에서 선택하세요.</p>
      <button v-if="picked" type="button" @click="roads">{{busy?'도로 불러오기 중단':path?'도로 숨기기':'주변 도로 보기'}}</button>
    </div>
    <p class="hint" v-if="status" role="status">{{status}}</p>
    <p class="hint" v-else-if="picked">원은 반경 100m입니다. {{path?'주변 도로 연결선 · © OpenStreetMap contributors':'도로를 처음 열 때 전국 도로망을 내려받습니다.'}}</p>
  </section>
</template>
<style scoped src="../../design/components/map/CrossErrorMap.css"></style>
