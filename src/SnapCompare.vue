<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {Minus,Plus,X,LocateFixed,Scan} from 'lucide-vue-next'
import type {Geometry} from 'geojson'
import type {Preview,Surface} from './snap'
const props=defineProps<{preview:Preview}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>()
const p=props.preview
const origin=p.before.type==='Polygon'?p.before.coordinates[0][0]:p.before.coordinates[0][0][0]
// 큰 원점 좌표를 빼고 그려 센티미터 차이를 유지한다. 화면의 위쪽이 북쪽이다.
function local(v:number[]){return [v[0]-origin[0],origin[1]-v[1]]}
function path(g:Surface){
  const rings=g.type==='Polygon'?g.coordinates:g.coordinates.flat()
  return rings.map(r=>'M'+r.map(local).join('L')+'Z').join('')
}
const sides=[
  {title:'보정 전',area:p.beforeArea,face:path(p.before),base:path(p.originalReference)},
  {title:'보정 후',area:p.afterArea,face:path(p.after),base:path(p.reference)}
]
function extent(...geometries:Geometry[]){
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  function read(c:unknown){
    if(!Array.isArray(c)||!c.length)return
    if(Array.isArray(c[0])){c.forEach(read);return}
    const [x,y]=local(c)
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  function visit(g:Geometry){if(g.type==='GeometryCollection')g.geometries.forEach(visit);else read(g.coordinates)}
  geometries.forEach(visit)
  return {x:(left+right)/2,y:(top+bottom)/2,span:Math.max(.1,right-left,bottom-top)*1.25}
}
const full=extent(p.before,p.after,p.originalReference,p.reference)
const focus=extent(p.focus)
const view=ref({...full})
const box=computed(()=>{
  const {x,y,span}=view.value
  return [x-span/2,y-span/2,span,span].join(' ')
})
const unit=computed(()=>10**Math.floor(Math.log10(view.value.span/3)))
function zoom(factor:number){
  view.value.span=Math.max(.005,Math.min(full.span*5,view.value.span*factor))
}
let drag:{x:number,y:number,id:number}|undefined
function start(e:PointerEvent){
  const svg=e.currentTarget as SVGSVGElement
  svg.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,id:e.pointerId}
}
function move(e:PointerEvent){
  if(!drag||e.pointerId!==drag.id)return
  const rect=(e.currentTarget as SVGSVGElement).getBoundingClientRect()
  const ratio=view.value.span/Math.min(rect.width,rect.height)
  view.value.x+=(drag.x-e.clientX)*ratio
  view.value.y+=(drag.y-e.clientY)*ratio
  drag.x=e.clientX;drag.y=e.clientY
}
onMounted(()=>dialog.value?.showModal())
</script>
<template>
  <dialog ref="dialog" aria-label="보정 전후 비교" @close="emit('close')">
    <div class="compare">
      <div class="heading"><h2>보정 전후 비교</h2><button aria-label="비교 닫기" @click="dialog?.close()"><X/></button></div>
      <div class="actions">
        <button @click="view={...full}"><Scan/>두 면 전체</button>
        <button @click="view={...focus}"><LocateFixed/>오류 위치</button>
        <button aria-label="비교 확대" @click="zoom(.5)"><Plus/></button>
        <button aria-label="비교 축소" @click="zoom(2)"><Minus/></button>
      </div>
      <div class="pair">
        <section v-for="(side,i) in sides" :key="i">
          <div><strong>{{side.title}}</strong><span>{{side.area.toFixed(3)}} m²</span></div>
          <svg :aria-label="side.title+' 경계 지도'" role="img" :viewBox="box" @pointerdown="start" @pointermove="move"
              @lostpointercapture="drag=undefined" @wheel.prevent="zoom($event.deltaY>0?1.3:1/1.3)">
            <defs><pattern :id="'grid-'+i" patternUnits="userSpaceOnUse" :width="unit" :height="unit">
              <path :d="'M0 '+unit+'V0H'+unit" stroke="#cdd1d5" stroke-width="1.5" fill="none" vector-effect="non-scaling-stroke"/>
            </pattern></defs>
            <rect :x="view.x-view.span*5" :y="view.y-view.span*5" :width="view.span*10" :height="view.span*10" :fill="'url(#grid-'+i+')'"/>
            <path :d="side.base" class="base" fill-rule="evenodd" vector-effect="non-scaling-stroke"/>
            <path :d="side.face" class="target" fill-rule="evenodd" vector-effect="non-scaling-stroke"/>
          </svg>
        </section>
      </div>
      <div class="info"><span>EPSG:5186</span><span>격자 한 칸 {{unit<1?Number((unit*100).toFixed(2))+' cm':unit+' m'}}</span><span>회색은 기준 면</span></div>
      <small>두 지도를 함께 이동하고 확대합니다. {{p.changed?'아직 적용하지 않은 미리보기입니다.':'적용할 변경이 없습니다.'}}</small>
    </div>
  </dialog>
</template>
<style scoped>
dialog{border:1px solid var(--edge);border-radius:6px;padding:0;width:min(1160px,96vw);height:min(760px,94dvh);color:var(--ink);background:var(--paper)}
dialog::backdrop{background:var(--scrim)}
.compare{display:flex;flex-direction:column;gap:8px;padding:16px;height:100%}
.actions,.pair section div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
button{padding:8px 12px}
.pair{display:grid;flex:1;min-height:0;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:8px}
section{display:flex;flex-direction:column;border:1px solid var(--edge);--tone:var(--error)}
section+section{--tone:var(--success)}
.pair section div{padding:8px 12px;background:var(--surface);justify-content:space-between;border-top:3px solid var(--tone)}
.info{display:flex;flex-wrap:wrap;gap:4px 16px}
span,.info{font:13px var(--number),var(--body)}
svg[role=img]{flex:1;min-height:0;width:100%;touch-action:none;cursor:grab}
svg[role=img]:active{cursor:grabbing}
.base,.target{stroke-width:2;fill-opacity:.2;stroke:currentColor;fill:currentColor}
.base{color:var(--secondary)}
.target{color:var(--tone);stroke-width:3}
small{font-size:13px;color:var(--secondary)}
@media(max-width:680px){
 .pair{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr))}
 .compare{padding:8px;gap:8px}
 .actions button{font-size:13px;padding:4px;gap:4px}
}
</style>
