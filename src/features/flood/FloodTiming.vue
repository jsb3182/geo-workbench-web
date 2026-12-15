<script setup lang="ts">
import {computed} from 'vue'
import {ArrowLeft} from 'lucide-vue-next'
import {intervals,timingLabels,type Timing,type TimingMode,type timingBands} from './floodTiming'
import {timeHues} from './floodScene'

const props=defineProps<{timing:Timing,bands:ReturnType<typeof timingBands>,paired:boolean}>()
const mode=defineModel<TimingMode>('mode',{required:true})
const planB=defineModel<boolean>('planB',{required:true})
const onlyEnd=defineModel<boolean>('onlyEnd',{required:true})
defineEmits<{close:[]}>()
const sizes=computed(()=>onlyEnd.value?props.bands.endAreas:props.bands.areas)
const total=(values:number[])=>values.reduce((a,b)=>a+b,0)
const number=(n:number)=>n.toLocaleString('ko-KR')+' m²'
</script>

<template>
  <section class="timing" aria-label="전체 시간 침수 분석">
    <div class="switches">
      <div class="modes">
        <button v-for="(label,id) in timingLabels" :key="id" :aria-pressed="mode===id" @click="mode=id">{{label}}</button>
      </div>
      <div v-if="paired" class="plans">
        <button aria-label="시간 지도 조건 A" :aria-pressed="!planB" @click="planB=false">A 기준</button>
        <button aria-label="시간 지도 조건 B" :aria-pressed="planB" @click="planB=true">B 비교</button>
      </div>
      <button class="back" aria-label="수심으로 복귀" @click="$emit('close')"><ArrowLeft/>수심으로 복귀</button>
    </div>
    <div class="summary">
      <b>0~{{timing.minutes}}분 · 2분 간격</b>
      <span v-if="!total(bands.areas)">침수 기록 없음</span>
      <span v-else>한 번 이상 침수 <strong>{{number(total(bands.areas))}}</strong></span>
      <label><input type="checkbox" v-model="onlyEnd" aria-label="종료 시 침수만"/>종료 시 침수만 <strong>{{number(total(bands.endAreas))}}</strong></label>
    </div>
    <div class="bands" role="group" aria-label="시간 구간별 면적">
      <div v-for="(label,i) in intervals" :key="label">
        <i :style="{background:timeHues[mode][i]}"/>
        <span>{{label}}</span><strong>{{number(sizes[i])}}</strong>
      </div>
    </div>
    <p v-if="onlyEnd&&!total(bands.endAreas)">마지막 기록에서 수심이 1cm 이상인 곳이 없습니다.</p>
    <p v-else-if="mode==='first'">수심이 1cm 이상으로 처음 기록된 시각입니다. 실험 시작부터 몇 분이 지났는지 보여 줍니다.</p>
    <p v-else>2분마다 수심이 1cm 이상이면 다음 2분을 더합니다. 마지막 기록 이후는 제외합니다.</p>
  </section>
</template>
<style scoped src="../../design/components/flood/FloodTiming.css"></style>
