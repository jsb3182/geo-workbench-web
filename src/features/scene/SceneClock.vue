<script setup lang="ts">
import {computed,onBeforeUnmount,ref,shallowRef,watch,watchEffect} from 'vue'
import {ChevronDown,ChevronUp,FileUp,Pause,Play,RotateCcw,Sun,Timer,Waves} from 'lucide-vue-next'
import {clockText,depthColors,exampleFlood,floodBytes,koreaTime,kstDay,readFlood,summary,type Flood} from './sceneTime'
import type {FrameState} from './sceneRender'

const props=defineProps<{real:boolean,suspended?:boolean}>()
const emit=defineEmits<{frame:[value?:FrameState],locate:[water:Flood],simulate:[]}>()
const folded=ref(false),sun=ref(true),date=ref(kstDay()),minute=ref(900),shadows=ref(false)
const index=ref(0),peak=ref(2),water=shallowRef<Flood>(),sample=ref(false)
const playing=ref(false),speed=ref(1),error=ref(''),reading=ref(false)
const end=computed(()=>sun.value?1439:(water.value?.times.length??1)-1)
const label=computed(()=>sun.value?clockText(minute.value):water.value?.times[index.value]||'—')
const stats=computed(()=>water.value?summary(water.value,index.value):undefined)
let ticket=0
const picking=ref(false)
function cancelPick(){picking.value=false}
function takePick(){
  const active=picking.value
  cancelPick()
  return active
}
defineExpose({takePick})
watch([sun,folded,()=>props.suspended],cancelPick)
function stop(){playing.value=false}
watch(()=>props.suspended,paused=>{if(paused)stop()})
function mode(day:boolean){
  stop()
  ticket++
  reading.value=false
  error.value=''
  sun.value=day
  sample.value=!day&&!props.real
  water.value=sample.value?exampleFlood(peak.value):undefined
  index.value=sample.value?12:0
}
function toggle(){
  if(!playing.value){
    if(sun.value&&minute.value===1439)minute.value=0
    if(!sun.value&&index.value===end.value)index.value=0
  }
  playing.value=!playing.value
}
function setTime(event:Event){
  stop()
  const value=(event.target as HTMLInputElement).valueAsNumber
  if(sun.value)minute.value=value
  else index.value=value
}
async function load(event:Event){
  cancelPick()
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(!file)return
  stop()
  const id=++ticket
  reading.value=true
  error.value=''
  sample.value=false
  index.value=0
  water.value=undefined
  try{
    if(!/\.geojson$/i.test(file.name)||file.size>floodBytes)throw Error('5MB 이하의 .geojson 파일만 열 수 있습니다.')
    const text=await file.text()
    if(ticket!==id)return
    water.value=readFlood(JSON.parse(text))
  }catch(e){
    if(ticket===id)error.value=e instanceof Error&&!(e instanceof SyntaxError)?e.message:'GeoJSON 파일 형식을 확인하세요.'
  }finally{if(ticket===id)reading.value=false}
}
watch(peak,()=>{if(sample.value){stop();water.value=exampleFlood(peak.value)}})
watchEffect(onCleanup=>{
  if(!playing.value)return
  const timer=window.setInterval(()=>{
    if(sun.value)minute.value=(minute.value+10)%1440
    else if(index.value<end.value){
      index.value++
      if(index.value===end.value)stop()
    }
  },(sun.value?240:650)/speed.value)
  onCleanup(()=>clearInterval(timer))
})
watchEffect(()=>{
  if(folded.value){emit('frame');return}
  if(!sun.value){emit('frame',{flood:water.value,index:index.value});return}
  if(!props.real){emit('frame',{date:new Date(0),minute:minute.value,shadows:false});return}
  try{
    const time=koreaTime(date.value,minute.value)
    error.value=''
    emit('frame',{date:time,minute:minute.value,shadows:shadows.value})
  }catch{stop();error.value='1900~2099년 사이의 날짜를 지정하세요.';emit('frame')}
})
function hidden(){if(document.hidden)stop()}
document.addEventListener('visibilitychange',hidden)
onBeforeUnmount(()=>{ticket++;document.removeEventListener('visibilitychange',hidden);emit('frame')})
</script>

<template>
  <section class="timeline" aria-label="3D 시간 제어" :class="{folded}">
    <button v-if="folded" @click="folded=false"><Timer/>시간 설정<ChevronUp/></button>
    <template v-else>
      <div class="bar">
        <div class="modes">
          <button :aria-pressed="sun" @click="!sun&&mode(true)"><Sun/>일조</button>
          <button :aria-pressed="!sun" @click="sun&&mode(false)"><Waves/>침수</button>
        </div>
        <span class="context">{{sun?(real?'한국 시각 KST':'가상 일조 KST'):sample?'가상 수위 (예측 아님)':'결과 재생 KST'}}</span>
        <button aria-label="시간 설정 닫기" title="닫고 기본 조명으로 복귀" @click="stop();folded=true"><ChevronDown/></button>
      </div>
      <div v-if="sun&&real" class="settings-row">
        <input type="date" aria-label="일조 날짜" v-model="date" min="1900-01-01" max="2099-12-31" @input="stop">
        <label><input type="checkbox" v-model="shadows">그림자</label>
      </div>
      <div v-if="!sun" class="settings-row">
        <button v-if="real" class="play" @click="stop();emit('simulate')"><Waves/>지형 침수 실험</button>
        <button v-if="real" class="load" :aria-pressed="picking" @click="stop();picking=!picking">{{picking?'선택 취소':'지도에서 선택'}}</button>
        <label v-if="sample">수위
          <select aria-label="최고 가상 수위" v-model.number="peak">
            <option v-for="h in [1,2,3]" :key="h" :value="h">{{h}} m</option>
          </select>
        </label>
        <button v-else-if="!real" @click="mode(false)">예제</button>
        <label class="load"><FileUp/>{{reading?'읽는 중':'침수심 파일'}}<input aria-label="침수심 GeoJSON" type="file" accept=".geojson" @change="load"></label>
        <button v-if="water&&!sample" @click="emit('locate',water)" title="실제 지도에서는 해당 지역의 브이월드 타일을 받습니다">위치로</button>
      </div>
      <p v-if="picking" role="status">3D 지도에서 침수 실험의 중심을 누르세요.</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <p v-else-if="!sun&&!water"><template v-if="real">지형 침수 실험에서 지역과 강우 조건을 선택하거나 </template>시간별 수심이 있는 GeoJSON을 여세요. 이 탭에서만 읽습니다. <a href="./guides/spatial-analysis/#scene" target="_blank" rel="noopener">파일 형식</a></p>
      <div v-if="!sun&&water&&stats" class="measure">
        <span>{{sample?'가상':'입력'}} 최대 {{stats.max.toFixed(2)}} m</span>
        <span>{{sample?'침수 격자':'침수 구역'}} {{stats.wet.toLocaleString('ko-KR')}}개</span>
      </div>
      <div class="transport">
        <button class="play" :aria-label="playing?'일시정지':'타임랩스 재생'" :disabled="sun?!!error:!water" @click="toggle"><Pause v-if="playing"/><Play v-else/></button>
        <time>{{label}}</time>
        <input class="scrub" :class="{water:!sun}" aria-label="재생 시점" :aria-valuetext="label" type="range" min="0" :max="end" step="1" :disabled="!end" :value="sun?minute:index" @input="setTime">
        <select aria-label="재생 속도" v-model.number="speed"><option v-for="s in [.5,1,2]" :key="s" :value="s">{{s}}×</option></select>
        <button aria-label="시간 초기화" @click="stop();minute=720;index=0"><RotateCcw/></button>
      </div>
      <div v-if="!sun&&water" class="scale">
        <span v-for="(color,i) in depthColors" :key="color"><i :style="{background:color}"/>{{['0~0.3','0.3~0.5','0.5~1','1+ m'][i]}}</span>
        <a href="./guides/spatial-analysis/#scene" target="_blank" rel="noopener">기준</a>
      </div>
    </template>
  </section>
</template>

<style scoped src="../../design/components/scene/SceneClock.css"></style>
