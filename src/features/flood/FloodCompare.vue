<script setup lang="ts">
import {computed} from 'vue'
import {changeLabels,changeAreas,type Result,type DepthFrame,type FloodLayer} from './floodModel'
import {changeHues} from './floodScene'
const groups=['added','removed','both','deeper','shallower','similar'] as const
const props=defineProps<{result:Result,index:number}>()
const active=defineModel<FloodLayer>({required:true})
const rows=computed(()=>[props.result.frames,props.result.comparison!])
const areas=computed(()=>changeAreas(props.result.frames[props.index].depth,props.result.comparison![props.index].depth))
const delta=computed(()=>{
  const [a,b]=rows.value.map(seq=>seq[props.index])
  return {area:b.area-a.area,max:(b.max-a.max)*100}
})
function signed(n:number,digits=0){
  const value=Number(n.toFixed(digits))
  return (value>0?'+':'')+value.toLocaleString('ko-KR',{minimumFractionDigits:digits})
}
const peak=computed(()=>Math.max(...rows.value.flatMap(seq=>seq.map(f=>f.area))))
const chart=computed(()=>{
  const scale=Math.max(1,peak.value)
  return rows.value.map(seq=>seq.map((f:DepthFrame,i)=>[i*180/(seq.length-1),44-40*f.area/scale].join(',')).join(' '))
})
</script>
<template>
  <div class="compare" role="group" aria-label="같은 시각의 침수 비교">
    <div class="headings"><span>지도 선택</span><span>1cm 이상 면적</span><span>최대 수심</span></div>
    <button v-for="(seq,i) in rows" :key="i" :aria-pressed="active===(i?'b':'a')"
      :aria-label="i?'비교 B 지도':'기준 A 지도'" @click="active=i?'b':'a'">
      <span>{{i?'B 비교':'A 기준'}}</span>
      <strong :data-testid="active===(i?'b':'a')?'wet':undefined">{{seq[index].area.toLocaleString('ko-KR')}} m²</strong>
      <strong>{{(seq[index].max*100).toFixed(1)}} cm</strong>
    </button>
    <button class="delta" aria-label="침수 증감 지도" :aria-pressed="active==='change'" @click="active='change'">
      <span>증감 지도</span><span>{{signed(delta.area)}} m²</span><span>{{signed(delta.max,1)}} cm</span>
    </button>
    <figure>
      <figcaption>침수 면적 변화 <span>A 실선 · B 점선</span></figcaption>
      <svg viewBox="0 0 180 48" preserveAspectRatio="none" role="img" aria-label="전체 시간에 따른 두 조건의 1cm 이상 침수 면적 변화">
        <path d="M0 4H180 M0 24H180 M0 44H180" stroke="var(--scene-edge)" fill="none"/>
        <polyline v-for="(line,i) in chart" :key="i" :points="line" :stroke="i?'var(--scene-focus)':'var(--scene-water)'"
          :stroke-dasharray="i?'5 3':undefined" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/>
        <path :d="'M'+index*180/(result.frames.length-1)+' 0v48'" stroke="currentColor"/>
      </svg>
      <div class="axis"><span>0분</span><span>최고 {{peak.toLocaleString('ko-KR')}} m²</span><span>{{(result.frames.length-1)*2}}분</span></div>
    </figure>
    <section v-if="active==='change'" class="zones" role="group" aria-label="같은 시각의 침수 증감 면적">
      <div v-for="key in groups" :key="key">
        <span><i v-if="key!=='both'" :style="{background:changeHues[key]}"/>{{key==='both'?'모두 침수':changeLabels[key]}}</span>
        <strong>{{areas[key].toLocaleString('ko-KR')}} m²</strong>
      </div>
    </section>
  </div>
</template>
<style scoped src="../../design/components/flood/FloodCompare.css"></style>
