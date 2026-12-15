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
<style scoped src="../../design/components/flood/FloodChart.css"></style>
