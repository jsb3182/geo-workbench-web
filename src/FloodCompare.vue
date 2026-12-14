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
<style scoped>
.compare{display:grid;grid-template-columns:minmax(330px,1.3fr) 1fr;gap:4px 28px;align-items:center}
.compare button,.headings{display:grid;grid-template-columns:.75fr 1.25fr 1fr;align-items:center;gap:4px;grid-column:1;width:100%;padding:4px 12px;text-align:right;border:1px solid transparent;font:14px var(--number)}
.headings{font:13px var(--body);color:var(--scene-hint)}
.compare button{white-space:nowrap;background:var(--scene-menu);color:var(--scene-white);min-height:32px}
.compare button[aria-pressed=true]{border-color:var(--scene-water);background:var(--scene-over)}
.compare button:hover{border-color:var(--scene-white)}
.compare button:active{background:var(--scene-over)}
.compare :is(button,div)>:first-child{text-align:left;font-family:var(--body)}
.compare button:first-of-type span{color:var(--scene-water)}
.compare button:nth-of-type(2) span{color:var(--scene-focus)}
.delta span:first-child{font-weight:700}
.delta span:first-child::after{content:" B − A";font:12px var(--number);color:var(--scene-hint)}
@media(max-width:980px){.delta span:first-child::after{display:none}}
.zones{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,1fr);gap:4px 24px;margin-top:4px;line-height:1.4}
.zones div{display:flex;align-items:center;justify-content:space-between;font-size:13px;gap:4px}
.zones span{display:flex;align-items:center;gap:4px}
.zones i{height:12px;width:12px;border:1px solid var(--scene-hint)}
.zones strong{font:600 13px var(--number)}
.zones div:nth-child(-n+3){border-bottom:1px solid var(--scene-edge);padding-bottom:4px}
.zones div:nth-child(3) span{font-weight:700}
@media(max-width:700px),(max-height:540px){
  .zones{gap:4px;margin-top:2px}
  .zones div{flex-direction:column;gap:0;font-size:12px}
  .zones strong{font-size:12px}
  .zones i{width:10px;height:10px}
}
figure{margin:0;grid-column:2;grid-row:1/5}
figcaption{display:flex;justify-content:space-between;font-size:13px}
figcaption span{color:var(--scene-hint)}
.axis{display:flex;justify-content:space-between;color:var(--scene-hint);font-size:12px}
svg{width:100%;height:60px;display:block;margin-top:8px}
@media(max-width:700px),(max-height:540px){
  figure{display:none}.compare{grid-template-columns:1fr;gap:2px}
  .compare button,.headings{font-size:12px;padding:2px 4px}
}
@media(min-width:540px) and (max-height:350px){
  .compare button{min-height:28px}
}
</style>
