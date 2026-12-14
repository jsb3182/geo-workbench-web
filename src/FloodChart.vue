<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {X} from 'lucide-vue-next'
import {wetDepth,type FloodLayer,type Result} from './floodModel'
import {depthLabel,depthTrace} from './floodTiming'

const props=defineProps<{result:Result,cell:number,index:number}>()
const layer=defineModel<FloodLayer>({required:true})
const emit=defineEmits<{seek:[index:number],close:[]}>()
const slider=ref<HTMLInputElement>()
onMounted(()=>slider.value?.focus({preventScroll:true}))
const end=computed(()=>props.result.frames.length-1)
const lines=computed(()=>{
  const {frames,comparison}=props.result
  return (comparison?[frames,comparison]:[frames]).map((seq,i)=>({
    ...depthTrace(seq,props.cell),name:i?'B':'A',key:(i?'b':'a') as FloodLayer
  }))
})
const ceiling=computed(()=>2*Math.ceil(Math.max(1,...lines.value.map(l=>l.values[l.peak]*100))/2))
const x=(i:number)=>i*100/end.value
const y=(metres:number)=>100*(1-metres*100/ceiling.value)
const paths=computed(()=>lines.value.map(l=>l.values.map((v,i)=>x(i)+','+y(v)).join(' ')))
const description=computed(()=>[props.index*2+'분',...lines.value.map(l=>{
  const v=l.values[props.index]
  return l.name+' '+depthLabel(v)+', '+(v>=wetDepth?'침수':'1cm 미만')
})].join(' · '))
function seek(e:Event){emit('seek',(e.target as HTMLInputElement).valueAsNumber)}
</script>
<template>
  <section class="profile" aria-label="선택 지점 수심 그래프">
    <div class="heading">
      <b>선택 지점 수심</b>
      <span>색 띠는 수심 1cm 이상</span>
      <button aria-label="그래프 닫기" @click="emit('close')"><X/></button>
    </div>
    <div class="series">
      <button v-for="(line,i) in lines" :key="line.key" :class="{second:i}"
        :aria-label="i?'비교 B 지도':'기준 A 지도'" :aria-pressed="layer===line.key" @click="layer=line.key">
        <b><i/>{{line.name}}</b><strong>{{depthLabel(line.values[index])}}</strong>
        <span v-if="line.wet.length">최고 {{depthLabel(line.values[line.peak])}} · {{line.peak*2}}분</span>
        <span v-else>침수 기록 없음</span>
      </button>
    </div>
    <div class="plot">
      <div class="scale"><span>{{ceiling}} cm</span><span>{{ceiling/2}}</span><span>0</span></div>
      <div class="track">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H100 M0 50H100 M0 100H100" stroke="var(--scene-edge)" vector-effect="non-scaling-stroke"/>
          <polyline v-for="(path,i) in paths" :key="i" :points="path" :class="{second:i}"
            stroke="currentColor" :stroke-dasharray="i?'5 4':undefined" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/>
        </svg>
        <div v-for="(line,i) in lines" :key="i" class="strip" :class="{second:i}">
          <b>{{line.name}}</b>
          <i v-for="[from,to] in line.wet" :key="from" :style="{left:x(from)+'%',width:x(to-from)+'%'}"/>
        </div>
        <div class="cursor" :style="{left:x(index)+'%'}"></div>
        <span v-for="(line,i) in lines" :key="i" class="dot" :class="{second:i}"
          :style="{left:x(index)+'%',top:y(line.values[index])+'%'}"/>
        <input ref="slider" type="range" min="0" :max="end" step="1" :value="index" aria-label="그래프 시각"
          :aria-valuetext="description" @input="seek" @pointerdown="emit('seek',index)"/>
      </div>
      <div class="axis"><span>0분</span><span>{{end}}분</span><span>{{end*2}}분</span></div>
    </div>
  </section>
</template>
<style scoped>
.profile{display:grid;grid-template-columns:310px minmax(0,1fr);gap:4px 24px;font-size:13px;align-items:center}
.heading,.series button,.axis,.scale{display:flex;align-items:center;gap:8px}
.heading b{font-size:15px}
.heading span,.scale,.axis{color:var(--scene-hint)}
button{background:var(--scene-menu);color:inherit;border:1px solid var(--scene-input);padding:4px 8px;min-height:32px}
button:hover:not(:disabled){color:var(--scene-white);background:var(--scene-over)}
button[aria-pressed=true]{border-color:currentColor;background:var(--scene-over)}
button:focus-visible,.track:focus-within{outline:3px solid var(--scene-focus);outline-offset:3px}
.heading button{margin-left:auto;padding:4px 8px}
.series{display:grid;gap:4px}
.series button,.track{color:var(--scene-water)}
.series button{justify-content:start;gap:4px;flex-wrap:wrap}
.series button b{display:flex;align-items:center;gap:4px}
.series button span{margin-left:auto;font-size:12px;color:var(--scene-white);font-weight:400}
.series i{width:16px;border-top:2px solid}
.series .second i{border-top-style:dashed}
.series strong{font:600 14px var(--number)}
.plot{grid-area:1/2/3/3;position:relative;padding:8px 8px 0 56px}
.scale{position:absolute;right:calc(100% - 48px);top:0;height:86px;flex-direction:column;align-items:end;white-space:nowrap}
.scale,.axis{justify-content:space-between;font:12px var(--number)}
.track{position:relative;height:70px;overflow:visible}
.track svg{display:block;width:100%;height:100%;overflow:visible}
.track .second,.series button.second{color:var(--scene-focus)}
.strip{position:relative;height:6px;background:var(--scene-over);margin-top:8px}
.strip b{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%)}
.strip i{position:absolute;height:100%;min-width:2px;background:currentColor}
.cursor{position:absolute;top:0;height:calc(100% + 28px);border-left:1px solid var(--scene-white)}
.dot{position:absolute;width:9px;height:9px;background:currentColor;border:2px solid var(--scene-panel);border-radius:50%;transform:translate(-50%,-50%)}
.track input{position:absolute;inset:0;margin:0;padding:0;height:calc(100% + 28px);border:0;opacity:0;cursor:crosshair;appearance:none}
/* 그래프의 가로축과 입력 범위를 같은 위치에서 시작하고 끝낸다. */
.track input::-webkit-slider-thumb{appearance:none;width:1px;height:100%}
.track input::-moz-range-thumb{width:1px;border:0}
.axis{margin-top:32px}
@media(max-width:820px),(max-height:540px){
  .profile{display:block}
  .series{margin:4px 0}
  .plot{margin-top:8px}
  .series button{padding:4px}
}
@media(max-height:650px){
  .track{height:46px}
  .scale{height:62px}
  .series{gap:4px}
  .series button span,.heading span{font-size:11px}
  .series strong{font-size:12px}
}
@media(min-width:540px) and (max-height:350px){
  .heading button,.series button{min-height:28px;padding-block:2px}
  .plot{margin-top:4px}
}
</style>
