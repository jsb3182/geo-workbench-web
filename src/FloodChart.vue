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
const vacant=computed(()=>multi.value?[1,2,3].filter(id=>!props.points.some(p=>p.id===id)):[])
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
function jump(slot:number,at:number){
  if(!multi.value)layer.value=slot===1?'a':'b'
  emit('seek',at)
}
function remove(id:number){
  if(multi.value&&props.points.length>1)slider.value?.focus({preventScroll:true})
  emit('remove',id)
}
function seek(e:Event){emit('seek',(e.target as HTMLInputElement).valueAsNumber)}
</script>
<template>
  <section class="profile" :class="{multi}" :style="{'--count':multi?3:lines.length}" aria-label="선택 지점 수심 그래프">
    <div class="heading">
      <button @click="emit('toggle')">{{multi?'한 지점':'지점 비교'}}</button>
      <template v-if="multi">
        <button aria-label="기준 A 지도" :aria-pressed="layer==='a'" @click="layer='a'">A 기준</button>
        <button v-if="result.comparison" aria-label="비교 B 지도" :aria-pressed="layer==='b'" @click="layer='b'">B 비교</button>
      </template>
      <b v-else>선택 지점 수심</b>
      <button aria-label="그래프 닫기" @click="emit('close')"><X/></button>
    </div>
    <div class="records" :class="multi?'samples':'series'">
      <div class="columns" aria-hidden="true">
        <span>현재 수심</span><span>첫 침수</span><span>최고 수심 · 시각</span><span>누적</span>
      </div>
      <div v-for="line in lines" :key="line.slot" :style="{gridRow:line.slot+1}" :class="'record point-'+line.slot">
        <div v-if="multi" class="current">
          <b><i/>{{line.name}}</b><strong>{{depthLabel(line.values[index])}}</strong>
        </div>
        <button v-else class="current" :aria-label="line.slot===1?'기준 A 지도':'비교 B 지도'"
          :aria-pressed="layer===(line.slot===1?'a':'b')" @click="layer=line.slot===1?'a':'b'">
          <b><i/>{{line.name}}</b><strong>{{depthLabel(line.values[index])}}</strong>
        </button>
        <button v-if="line.first!==null" class="jump"
          :aria-label="(multi?'지점 ':'조건 ')+line.name+' 첫 침수 '+line.first*2+'분'"
          :aria-current="index===line.first?'time':undefined" @click="jump(line.slot,line.first)">
          {{line.first*2}}분
        </button>
        <span v-else class="dry">기록 없음</span>
        <button v-if="line.values[line.peak]>0" class="jump"
          :aria-label="(multi?'지점 ':'조건 ')+line.name+' 최고 수심 '+depthLabel(line.values[line.peak])+' '+line.peak*2+'분'"
          :aria-current="index===line.peak?'time':undefined" @click="jump(line.slot,line.peak)">
          {{depthLabel(line.values[line.peak])}} · {{line.peak*2}}분
        </button>
        <span v-else class="dry">0.0 cm</span>
        <span class="duration" :title="line.first===end?'종료 시점만 침수 · 누적 0분':undefined">{{
          line.first===null?'—':line.first===end?'끝만 0분':line.duration+'분'
        }}</span>
        <button v-if="multi" class="remove" :aria-label="'지점 '+line.name+' 삭제'" @click="remove(line.slot)"><Trash2/></button>
      </div>
      <div v-for="n in vacant" :key="'empty'+n" class="vacant" :style="{gridRow:n+1}" aria-hidden="true">
        {{n}}번 지점 선택 대기
      </div>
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
.profile{--strips:calc(var(--count)*14px);display:grid;grid-template-columns:408px minmax(0,1fr);gap:4px 24px;font-size:13px;align-items:center}
.heading,.axis,.scale{display:flex;align-items:center;gap:8px}
.heading b{font-size:14px}
.heading button:first-child{background:var(--scene-selected);color:var(--scene-ink)}
.heading button[aria-pressed=true]:not(:first-child){border-color:var(--scene-water);color:var(--scene-water)}
.scale,.axis{color:var(--scene-hint)}
button{background:var(--scene-menu);color:inherit;border:1px solid var(--scene-input);padding:4px 8px;min-height:32px}
button:hover:not(:disabled){color:var(--scene-white);background:var(--scene-over)}
button[aria-pressed=true]{border-color:currentColor;background:var(--scene-over)}
button:focus-visible,.track:focus-within{outline:3px solid var(--scene-focus);outline-offset:3px}
.heading button:last-child{margin-left:auto}
.heading button{padding:4px 8px}
/* 지점을 추가하거나 삭제해도 지도 크기와 같은 격자의 화면 위치가 바뀌지 않게 한다. */
.records{display:grid;gap:4px;--cols:112px 64px 1fr 52px;font-size:13px;white-space:nowrap;text-align:center}
.samples{--cols:104px 64px 1fr 52px 32px;grid-template-rows:auto repeat(3,minmax(29px,auto))}
.columns,.record{display:grid;grid-template-columns:var(--cols);align-items:center;column-gap:4px}
.columns,.vacant,.dry{color:var(--scene-hint);font-size:12px}
.record{border-bottom:1px solid var(--scene-edge)}
.vacant{text-align:left;align-content:center;border-bottom:1px dashed var(--scene-edge)}
.records button{min-height:28px;padding:0}
.jump,.remove{background:transparent;border:0}
.jump{text-decoration:underline;text-underline-offset:3px}
.jump[aria-current=time]{background:var(--scene-over);font-weight:700;text-decoration:none}
.remove,.duration{color:var(--scene-white)}
.remove svg{width:16px;height:16px}
.current,.current b{display:flex;align-items:center;gap:4px;justify-content:center}
.current i{width:16px;border-top:2px solid}
.point-2 b i{border-top-style:dashed}
.point-3 b i{border-top-style:dotted}
.current strong{font:600 13px var(--number)}
.plot{grid-area:1/2/3/3;position:relative;padding:8px 8px 0 56px}
.scale{position:absolute;right:calc(100% - 48px);top:0;height:86px;flex-direction:column;align-items:end;white-space:nowrap}
.scale,.axis{justify-content:space-between;font:12px var(--number)}
.track{position:relative;height:70px;overflow:visible}
.track svg{display:block;width:100%;height:100%;overflow:visible}
.strip{position:relative;height:6px;background:var(--scene-over);margin-top:8px}
.strip b{position:absolute;right:calc(100% + 28px);font-size:11px;top:50%;transform:translateY(-50%)}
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
  .records{margin:4px 0}
  .heading{gap:4px}
  .plot{margin-top:8px}
}
@media(max-height:650px){
  .track{height:44px}
  .scale{height:60px}
  .records{gap:0}
  .samples{grid-template-rows:auto repeat(3,minmax(25px,auto))}
  .records button{min-height:24px}
}
@media(max-width:460px),(max-height:540px){
  .records{--cols:80px 48px 1fr 44px;font-size:12px}
  .samples{--cols:72px 48px 1fr 40px 24px}
  .columns,.record{column-gap:0}
  .columns,.dry,.current strong{font-size:11px}
  .current b{gap:2px}
  .current strong{font-family:var(--body);font-variant-numeric:tabular-nums}
  .current i{width:8px}
  .jump{font-size:12px}
  .samples .current{justify-content:space-between;padding-right:4px}
}
@media(max-width:355px),(min-width:540px) and (max-width:640px) and (max-height:540px){
  .jump,.duration{font-size:11px}
}
@media(min-width:540px) and (max-height:350px){
  .heading button{min-height:28px;padding-block:2px}
  .plot{margin-top:0}
  .records{margin:0}
  .multi{--strips:calc(var(--count)*12px)}
  .multi .strip{height:4px}
  .multi .axis{margin-top:var(--strips)}
  .multi .track{height:24px}
  .multi .scale{height:40px}
  .multi .scale span:nth-child(2){display:none}
}
</style>
