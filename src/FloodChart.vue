<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {X,Trash2} from 'lucide-vue-next'
import {wetDepth,type FloodLayer,type Result} from './floodModel'
import {depthLabel,depthTrace} from './floodTiming'
import {pointLines,type Point} from './floodPoints'

const props=defineProps<{result:Result,cell:number,index:number,points:Point[]}>()
const layer=defineModel<FloodLayer>({required:true})
const emit=defineEmits<{seek:[index:number],close:[],toggle:[],remove:[id:number]}>()
const slider=ref<HTMLInputElement>()
onMounted(()=>slider.value?.focus({preventScroll:true}))
const end=computed(()=>props.result.frames.length-1)
const multi=computed(()=>props.points.length>0)
const vacant=computed(()=>[1,2,3].filter(id=>!props.points.some(p=>p.id===id)))
const lines=computed(()=>{
  if(multi.value)return pointLines(props.points,props.result,layer.value)
  const {frames,comparison}=props.result
  return (comparison?[frames,comparison]:[frames]).map((seq,i)=>({
    ...depthTrace(seq,props.cell),name:i?'B':'A',slot:i+1
  }))
})
const ceiling=computed(()=>2*Math.ceil(Math.max(1,...lines.value.map(l=>l.values[l.peak]*100))/2))
const x=(i:number)=>i*100/end.value
const y=(metres:number)=>100*(1-metres*100/ceiling.value)
const paths=computed(()=>lines.value.map(l=>l.values.map((v,i)=>x(i)+','+y(v)).join(' ')))
const description=computed(()=>[props.index*2+'분',...lines.value.map(l=>{
  const v=l.values[props.index]
  return (multi.value?'지점 ':'')+l.name+' '+depthLabel(v)+', '+(v>=wetDepth?'침수':'1cm 미만')
})].join(' · '))
function remove(id:number){
  if(multi.value&&props.points.length>1)slider.value?.focus({preventScroll:true})
  emit('remove',id)
}
function seek(e:Event){emit('seek',(e.target as HTMLInputElement).valueAsNumber)}
</script>
<template>
  <section class="profile" :class="{multi}" :style="{'--strips':((multi?3:lines.length)*14)+'px'}" aria-label="선택 지점 수심 그래프">
    <div class="heading">
      <button @click="emit('toggle')">{{multi?'한 지점':'지점 비교'}}</button>
      <template v-if="multi">
        <button aria-label="기준 A 지도" :aria-pressed="layer==='a'" @click="layer='a'">A 기준</button>
        <button v-if="result.comparison" aria-label="비교 B 지도" :aria-pressed="layer==='b'" @click="layer='b'">B 비교</button>
      </template>
      <b v-else>선택 지점 수심</b>
      <button aria-label="그래프 닫기" @click="emit('close')"><X/></button>
    </div>
    <div v-if="multi" class="samples">
      <div v-for="line in lines" :key="line.slot" :style="{gridRow:line.slot}" :class="'point-'+line.slot">
        <b><i/>{{line.name}}</b>
        <strong>{{depthLabel(line.values[index])}}</strong>
        <span v-if="line.wet.length">최고 {{depthLabel(line.values[line.peak])}} · {{line.peak*2}}분</span>
        <span v-else>침수 기록 없음</span>
        <button :aria-label="'지점 '+line.name+' 삭제'" @click="remove(line.slot)"><Trash2/></button>
      </div>
      <div v-for="n in vacant" :key="'empty'+n" class="vacant" :style="{gridRow:n}" aria-hidden="true">
        {{n}}번 지점 선택 대기
      </div>
    </div>
    <div v-else class="series">
      <button v-for="(line,i) in lines" :key="line.slot" :class="'point-'+line.slot"
        :aria-label="i?'비교 B 지도':'기준 A 지도'" :aria-pressed="layer===(i?'b':'a')" @click="layer=i?'b':'a'">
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
          <polyline v-for="(path,i) in paths" :key="lines[i].slot" :points="path" :class="'point-'+lines[i].slot"
            stroke="currentColor" :stroke-dasharray="[undefined,'7 4','2 3'][lines[i].slot-1]" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/>
        </svg>
        <div v-for="line in lines" :key="line.slot" class="strip" :class="'point-'+line.slot">
          <b>{{line.name}}</b>
          <i v-for="[from,to] in line.wet" :key="from" :style="{left:x(from)+'%',width:x(to-from)+'%'}"/>
        </div>
        <div class="cursor" :style="{left:x(index)+'%'}"></div>
        <span v-for="line in lines" :key="line.slot" class="dot" :class="'point-'+line.slot"
          :style="{left:x(index)+'%',top:y(line.values[index])+'%'}"/>
        <input ref="slider" type="range" min="0" :max="end" step="1" :value="index" aria-label="그래프 시각"
          :aria-valuetext="description" @input="seek" @pointerdown="emit('seek',index)"/>
      </div>
      <div class="axis"><span>0분</span><span>색 띠 · 1cm 이상</span><span>{{end*2}}분</span></div>
    </div>
  </section>
</template>
<style scoped>
.profile{display:grid;grid-template-columns:310px minmax(0,1fr);gap:4px 24px;font-size:13px;align-items:center}
.heading,.series button,.axis,.scale{display:flex;align-items:center;gap:8px}
.heading b{font-size:14px}
.heading button:first-child{background:var(--scene-selected);color:var(--scene-ink)}
.heading button[aria-pressed=true]:not(:first-child){border-color:var(--scene-water);color:var(--scene-water)}
.heading span,.scale,.axis{color:var(--scene-hint)}
button{background:var(--scene-menu);color:inherit;border:1px solid var(--scene-input);padding:4px 8px;min-height:32px}
button:hover:not(:disabled){color:var(--scene-white);background:var(--scene-over)}
button[aria-pressed=true]{border-color:currentColor;background:var(--scene-over)}
button:focus-visible,.track:focus-within{outline:3px solid var(--scene-focus);outline-offset:3px}
.heading button:last-child{margin-left:auto}
.heading button{padding:4px 8px}
/* 지점을 추가하거나 삭제해도 지도 크기와 같은 격자의 화면 위치가 바뀌지 않게 한다. */
.samples{display:grid;grid-template-rows:repeat(3,minmax(29px,auto));gap:4px}
.samples .vacant{color:var(--scene-hint);font-size:12px;border-bottom-style:dashed}
.samples>div{display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--scene-edge)}
.samples button{min-height:28px;padding:4px 8px;border:0;color:var(--scene-white)}
.samples button:hover{color:var(--scene-focus)}
.samples button svg{width:16px;height:16px}
.samples span{margin-left:auto;color:var(--scene-white);font-size:12px}
.samples strong{font:600 13px var(--number);white-space:nowrap}
.series{display:grid;gap:4px}
.series button{justify-content:start;gap:4px;flex-wrap:wrap}
.series button b,.samples b{display:flex;align-items:center;gap:4px}
.series button span{margin-left:auto;font-size:12px;color:var(--scene-white);font-weight:400}
.series i,.samples i{width:16px;border-top:2px solid}
.point-2 b i{border-top-style:dashed}
.point-3 b i{border-top-style:dotted}
.series strong{font:600 14px var(--number)}
.plot{grid-area:1/2/3/3;position:relative;padding:8px 8px 0 56px}
.scale{position:absolute;right:calc(100% - 48px);top:0;height:86px;flex-direction:column;align-items:end;white-space:nowrap}
.scale,.axis{justify-content:space-between;font:12px var(--number)}
.track{position:relative;height:70px;overflow:visible}
.track svg{display:block;width:100%;height:100%;overflow:visible}
.strip{position:relative;height:6px;background:var(--scene-over);margin-top:8px}
.strip b{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%)}
.strip i{position:absolute;height:100%;min-width:2px;background:currentColor}
.cursor{position:absolute;top:0;height:calc(100% + var(--strips));border-left:1px solid var(--scene-white)}
.dot{position:absolute;width:9px;height:9px;background:currentColor;border:2px solid var(--scene-panel);border-radius:50%;transform:translate(-50%,-50%)}
.track input{position:absolute;inset:0;margin:0;padding:0;height:calc(100% + var(--strips));border:0;opacity:0;cursor:crosshair;appearance:none}
/* 그래프의 가로축과 입력 범위를 같은 위치에서 시작하고 끝낸다. */
.track input::-webkit-slider-thumb{appearance:none;width:1px;height:100%}
.track input::-moz-range-thumb{width:1px;border:0}
.axis{margin-top:calc(var(--strips) + 4px)}
.axis span:nth-child(2){font:12px var(--body);color:var(--scene-hint)}
@media(max-width:820px),(max-height:540px){
  .profile{display:block}
  .series,.samples{margin:4px 0}
  .samples>div{gap:4px}
  .heading{gap:4px}
  .plot{margin-top:8px}
  .series button{padding:4px}
}
@media(max-height:650px){
  .track{height:46px}
  .scale{height:62px}
  .series{gap:4px}
  .series button span,.heading span{font-size:11px}
  .series strong,.samples strong{font-size:12px}
  .samples{gap:0;grid-template-rows:repeat(3,minmax(25px,auto))}
  .samples button{min-height:24px}
  .samples span{font-size:11px}
}
@media(min-width:540px) and (max-height:350px){
  .heading button,.series button{min-height:28px;padding-block:2px}
  .plot{margin-top:4px}
  .samples{margin:0}
  .multi .track{height:32px}
  .multi .scale{height:48px}
  .multi .scale span:nth-child(2){display:none}
  .samples button{padding:0 4px}
}
</style>
