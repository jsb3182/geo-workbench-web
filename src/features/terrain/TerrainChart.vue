<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Profile} from './terrain'

const props=defineProps<{data:Profile,index:number}>()
const emit=defineEmits<{pick:[index:number]}>()
const svg=ref<SVGSVGElement>()
const low=computed(()=>Math.floor((props.data.min??0)/5)*5)
const high=computed(()=>Math.max(low.value+5,Math.ceil((props.data.max??0)/5)*5))
const x=(d:number)=>1000*d/props.data.distance
const y=(z:number)=>190-180*(z-low.value)/(high.value-low.value)
const active=computed(()=>props.data.samples[props.index])
const segments=computed(()=>{
  const parts:string[]=[]
  let line=''
  for(const s of props.data.samples){
    if(!Number.isFinite(s.z)){
      if(line)parts.push(line)
      line=''
    }else line+=' '+x(s.distance).toFixed(2)+','+y(s.z).toFixed(2)
  }
  if(line)parts.push(line)
  return parts
})
function choose(event:PointerEvent){
  const box=svg.value!.getBoundingClientRect()
  const distance=(event.clientX-box.left)/box.width*props.data.distance
  const rows=props.data.samples
  let a=0,b=rows.length-1
  while(a<b){
    const mid=(a+b)>>1
    if(rows[mid].distance<distance)a=mid+1
    else b=mid
  }
  emit('pick',a&&distance-rows[a-1].distance<rows[a].distance-distance?a-1:a)
}
</script>

<template>
  <div class="profile">
    <div class="axis"><span>{{high}} m</span><span>{{low}} m</span></div>
    <div class="plot">
      <svg ref="svg" viewBox="0 0 1000 200" preserveAspectRatio="none" role="img" aria-label="지형단면 그래프"
        @pointerdown="choose" @pointermove="event=>{if(event.pointerType==='mouse'||event.buttons)choose(event)}">
        <path class="grid" d="M0 10H1000 M0 100H1000 M0 190H1000"/>
        <polyline v-for="(points,i) in segments" :key="i" :points="points"/>
        <line v-if="active" :x1="x(active.distance)" :x2="x(active.distance)" y1="0" y2="200"/>
      </svg>
      <i v-if="active&&Number.isFinite(active.z)" :style="{left:x(active.distance)/10+'%',top:y(active.z)/2+'%'}"/>
    </div>
    <div class="distance"><span>0 m</span><span>{{Math.round(data.distance/2)}} m</span><span>{{Math.round(data.distance)}} m</span></div>
    <input aria-label="단면 위치" type="range" min="0" :max="data.samples.length-1" :value="index"
      :aria-valuetext="active?Math.round(active.distance)+' m':'시작'" @input="emit('pick',Number(($event.target as HTMLInputElement).value))">
  </div>
</template>
<style scoped src="../../design/components/terrain/TerrainChart.css"></style>
