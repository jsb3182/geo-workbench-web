<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watchEffect} from 'vue'
import {ArrowLeft,ChartNoAxesCombined,MapPin,Route,Undo2} from 'lucide-vue-next'
import type {XY} from '../../core/geo'
import {terrainSurface} from '../street/nationalTiles'
import {degrees,maxVertices,profile,step,type Surface,type TerrainMode} from './terrain'
import {drawRelief} from './relief'
import TerrainChart from './TerrainChart.vue'

const props=defineProps<{center:XY,mode:TerrainMode}>()
const emit=defineEmits<{back:[]}>()
const map=shallowRef<Surface>()
const canvas=ref<HTMLCanvasElement>()
const built=ref(''),error=ref(''),note=ref('')
const extent=ref(100),slopeMode=ref(props.mode==='slope')
const drawing=ref(props.mode==='profile'||props.mode==='climb'),line=ref<XY[]>([])
const cursor=ref<XY>([0,0])
const index=ref(100)
const legend=shallowRef<ReturnType<typeof drawRelief>>()
const localLine=computed<XY[]>(()=>line.value.length?line.value:[[-extent.value,0],[extent.value,0]])
const data=computed(()=>map.value&&localLine.value.length>=2?profile(map.value,localLine.value):undefined)
const sample=computed(()=>data.value?.samples[index.value])
const point=computed(()=>map.value?.point(...cursor.value))
const elevation=computed(()=>map.value?.height(...cursor.value))
const grade=computed(()=>map.value?.slope(...cursor.value))
const controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
onMounted(async()=>{
  try{
    const loaded=await terrainSurface(props.center,controller.signal)
    if(controller.signal.aborted)return
    built.value=loaded.built
    map.value=loaded.surface
  }catch{
    if(!controller.signal.aborted)error.value='전국 지형 자료를 확인할 수 없습니다. 위치와 연결 상태를 확인해 주세요.'
  }
})
watchEffect(()=>{
  if(map.value&&canvas.value)legend.value=drawRelief(canvas.value,map.value,extent.value,slopeMode.value)
},{flush:'post'})

const metres=(n?:number)=>n!==undefined&&Number.isFinite(n)?n.toFixed(1)+' m':'자료 없음'
const distance=(n:number)=>n>=1000?(n/1000).toFixed(2)+' km':Math.round(n)+' m'
const scale=(v:number)=>300+v/extent.value*300
const points=computed(()=>localLine.value.map(([x,y])=>scale(x)+','+scale(y)).join(' '))
const outside=(r:number)=>line.value.some(([x,y])=>Math.max(Math.abs(x),Math.abs(y))>r)
function follow(i:number){
  const s=data.value?.samples[i]
  if(!s)return
  index.value=i
  cursor.value=[s.x,s.y]
}
function reset(){
  line.value=[];drawing.value=false;note.value=''
  follow(extent.value)
}
function resize(){
  if(!line.value.length)reset()
  else if(Math.max(...cursor.value.map(Math.abs))>extent.value)cursor.value=[0,0]
}
function last(){
  note.value=''
  if(data.value)follow(data.value.samples.length-1)
  else if(line.value.length)cursor.value=line.value[0]
}
function undo(){
  if(!line.value.length)return
  line.value.pop()
  if(!line.value.length)reset()
  else last()
}
function choose(p:XY){
  note.value=''
  if(!drawing.value){cursor.value=p;return}
  if(line.value.length>=maxVertices){note.value='단면은 32개 지점까지 연결합니다.';return}
  const prev=line.value.at(-1)
  if(prev&&p[0]===prev[0]&&p[1]===prev[1]){note.value='다른 격자를 선택하세요.';return}
  line.value.push(p)
  last()
}
const clamp=(n:number)=>Math.min(extent.value,Math.max(-extent.value,Math.round(n)))
function pick(event:MouseEvent){
  const rect=(event.currentTarget as HTMLElement).getBoundingClientRect()
  choose([clamp(((event.clientX-rect.left)/rect.width*2-1)*extent.value),
    clamp(((event.clientY-rect.top)/rect.height*2-1)*extent.value)])
}
function key(event:KeyboardEvent){
  const [x,y]=cursor.value
  const shift=event.shiftKey?10:1
  if(event.key==='Enter')choose([clamp(x),clamp(y)])
  else if(event.key==='ArrowLeft')cursor.value=[clamp(x-shift),clamp(y)]
  else if(event.key==='ArrowRight')cursor.value=[clamp(x+shift),clamp(y)]
  else if(event.key==='ArrowUp')cursor.value=[clamp(x),clamp(y-shift)]
  else if(event.key==='ArrowDown')cursor.value=[clamp(x),clamp(y+shift)]
  else return
  event.preventDefault()
}
</script>

<template>
  <section class="terrain" aria-label="지형 분석">
    <div class="bar">
      <button @click="emit('back')"><ArrowLeft/>위치 다시 선택</button>
      <h2>지형 분석</h2>
      <small v-if="built">자료 변환 {{built}} · 30 m 격자</small>
    </div>
    <p v-if="error" class="warning" role="alert">{{error}}</p>
    <p v-else-if="!map" role="status">선택한 지역의 지형을 불러오고 있습니다.</p>
    <div v-else class="analysis">
      <div class="drawing">
        <div class="tools">
          <div class="options" role="group" aria-label="지도 표현">
            <button :aria-pressed="!slopeMode" @click="slopeMode=false">고도</button>
            <button :aria-pressed="slopeMode" @click="slopeMode=true">경사도</button>
          </div>
          <label>분석 폭
            <select aria-label="분석 폭" v-model.number="extent" @change="resize">
              <option v-for="r in [30,50,100,200]" :key="r" :value="r" :disabled="outside(r)">{{r*step*2/1000}} km</option>
            </select>
          </label>
        </div>
        <div class="land" tabindex="0" role="application" aria-label="상세 지형도" aria-describedby="terrain-help"
          @click="pick" @keydown="key">
          <canvas ref="canvas" aria-hidden="true"/>
          <svg viewBox="0 0 600 600" aria-hidden="true">
            <polyline class="casing" :points="points"/>
            <polyline :points="points"/>
            <circle v-for="([x,y],i) in localLine" :key="i" :cx="scale(x)" :cy="scale(y)" r="5"/>
            <circle class="pin" :cx="scale(cursor[0])" :cy="scale(cursor[1])" r="9"/>
          </svg>
          <span class="north">↑ 북</span>
          <span class="ruler">{{distance(extent*step/2)}}</span>
        </div>
        <div v-if="legend&&Number.isFinite(legend.min)" class="terrain-key">
          <span>{{slopeMode?'0°':Math.floor(legend.min)+' m'}}</span>
          <i :style="{background:'linear-gradient(90deg,'+legend.colors.join(',')+')'}"/>
          <span>{{slopeMode?'45° 이상':Math.ceil(legend.max)+' m'}}</span>
          <span class="blank">자료 없음</span>
        </div>
        <p v-else-if="legend" class="warning">분석할 육지 자료가 없습니다. 위치나 분석 폭을 바꾸세요.</p>
      </div>
      <div class="results">
        <div class="options" role="group" aria-label="지도 조작">
          <button :aria-pressed="!drawing" @click="drawing=false;note=''"><MapPin/>지점 확인</button>
          <button :aria-pressed="drawing" @click="drawing=true;note=''"><Route/>단면 그리기</button>
        </div>
        <p id="terrain-help">{{drawing?'지도에서 순서대로 최대 32개 지점을 선택하세요.':'지도에서 지점을 선택하세요. 단면은 아래 그래프에서 확인합니다.'}} 방향키로 이동하고 Enter로 선택할 수 있습니다.</p>
        <div class="readout" aria-live="polite">
          <div>선택 고도<strong>{{metres(elevation)}}</strong></div>
          <div>지형 경사<strong>{{grade!==undefined&&Number.isFinite(grade)?degrees(grade).toFixed(1)+'°':'자료 없음'}}</strong></div>
          <div>경사율<strong>{{grade!==undefined&&Number.isFinite(grade)?(grade*100).toFixed(1)+'%':'자료 없음'}}</strong></div>
        </div>
        <p v-if="point" class="coords">경도 {{point[0].toFixed(6)}} · 위도 {{point[1].toFixed(6)}}</p>
        <div class="heading">
          <h3><ChartNoAxesCombined/>지형단면</h3>
          <button v-if="line.length" @click="undo"><Undo2/>마지막 지점 취소</button>
          <button v-if="line.length" @click="reset">기본 단면</button>
        </div>
        <p v-if="note" role="status">{{note}}</p>
        <p v-if="!data">첫 지점을 선택했습니다. 다음 지점을 지정하면 단면을 그립니다.</p>
        <template v-else>
          <div class="caption"><span>{{line.length?line.length+'지점 경로':'중심 동서 단면'}}</span><b>수평거리 {{distance(data.distance)}}</b></div>
          <template v-if="data.min!==undefined">
            <TerrainChart :data="data" :index="index" @pick="follow"/>
            <div v-if="sample" class="caption">
              <span>시작점에서 {{distance(sample.distance)}}</span>
              <b>표고 {{metres(sample.z)}}</b>
            </div>
            <dl>
              <dt>최저 고도</dt><dd>{{metres(data.min)}}</dd>
              <dt>최고 고도</dt><dd>{{metres(data.max)}}</dd>
              <dt>누적 상승</dt><dd>{{metres(data.up)}}</dd>
              <dt>누적 하강</dt><dd>{{metres(data.down)}}</dd>
            </dl>
            <p v-if="data.gaps" class="warning" role="status">자료 없는 구간 {{data.gaps}}곳을 끊어 표시합니다. 누적값은 연결된 표본만 더합니다.</p>
          </template>
          <p v-else class="warning" role="status">경로에 육지 표본이 없습니다. 다른 지점을 선택하세요.</p>
        </template>
        <p>경사는 주변 3×3칸에서 가장 가파른 방향을 기준으로 합니다. 해안·0 m 이하와 결측은 제외하며 수목과 건물의 영향이 있을 수 있습니다.</p>
        <small>Mapzen과 Copernicus GLO-30 자료를 사용합니다. <a href="guides/spatial-analysis/#terrain-profile" target="_blank" rel="noopener noreferrer">계산 방법과 한계</a></small>
      </div>
    </div>
  </section>
</template>
<style scoped src="../../design/components/terrain/TerrainPanel.css"></style>
