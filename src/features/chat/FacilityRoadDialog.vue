<script setup lang="ts">
import {nextTick,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import type {XY} from '../../core/geo'
import type {createRoadClient} from '../roads/roadClient'
import {scanNearby} from './nearby'
import {rankFacilities,type RoadComparison,type RoadQuestion} from './facilityRoads'

const props=defineProps<{question:RoadQuestion,token:string,roads:ReturnType<typeof createRoadClient>}>()
const emit=defineEmits<{cancel:[edit?:boolean],done:[result:RoadComparison,radius:number,accuracy:number]}>()
const heading=ref<HTMLElement>(),progress=ref(''),warning=ref(''),radius=ref(props.question.radius)
const ranges=[...new Set([100,500,1000,2000,3000,radius.value])].sort((a,b)=>a-b)
const fix=shallowRef<{point:XY,accuracy:number,time:number}>()
const controller=new AbortController()
const {signal}=controller
let timer=0,attempt=0
function stop(){
  attempt++
  window.clearTimeout(timer)
  progress.value=''
}
function focus(){nextTick(()=>{if(!signal.aborted)heading.value?.focus()})}
onMounted(focus)
onBeforeUnmount(()=>{stop();controller.abort();fix.value=undefined})

function locate(){
  if(progress.value||signal.aborted||!props.token)return
  fix.value=undefined
  warning.value=''
  const id=++attempt
  function fail(text:string){
    if(signal.aborted||id!==attempt)return
    stop()
    warning.value=text
    focus()
  }
  const timeout='위치 조회 시간이 초과됐습니다. 다시 시도하세요.'
  try{
    if(!window.isSecureContext||!navigator.geolocation)return fail('HTTPS와 브라우저 위치 권한을 확인하세요.')
    progress.value='기기의 위치 권한을 확인하고 있습니다.'
    timer=window.setTimeout(()=>fail(timeout),20000)
    navigator.geolocation.getCurrentPosition(({coords,timestamp})=>{
      if(signal.aborted||attempt!==id)return
      const {longitude:x,latitude:y,accuracy}=coords
      if(![x,y,accuracy,timestamp].every(Number.isFinite)||accuracy<0||x<124||x>132.5||y<32||y>40)
        return fail('대한민국 도로망 범위에서 유효한 기기 위치를 확인할 수 없습니다.')
      if(accuracy>Math.min(250,radius.value/2))
        return fail('위치 오차가 커서 비교를 보류합니다. 위치 신호를 확인한 뒤 다시 시도하세요.')
      if(Math.abs(Date.now()-timestamp)>120000)return fail('위치가 오래됐습니다. 다시 조회하세요.')
      stop()
      fix.value={point:[x,y],accuracy:Math.ceil(accuracy),time:timestamp}
      focus()
    },e=>fail(e.code===1?'위치 권한이 차단됐습니다. 기기와 브라우저 권한을 확인하세요.':e.code===3?timeout:'위치를 확인하지 못했습니다. 다시 시도하세요.'),
      {enableHighAccuracy:true,timeout:12000,maximumAge:0})
  }catch{fail('브라우저 위치 권한을 확인하세요.')}
}

async function calculate(){
  const start=fix.value
  if(!start||progress.value||signal.aborted)return
  if(Math.abs(Date.now()-start.time)>120000){
    fix.value=undefined
    warning.value='위치가 오래됐습니다. 다시 조회하세요.'
    focus()
    return
  }
  warning.value=''
  progress.value='검색 범위 안의 시설을 확인하고 있습니다.'
  const message=(text:string)=>{if(!signal.aborted)progress.value=text}
  try{
    const {found,partial}=await scanNearby(props.token,props.question.term,{title:'내 위치',point:start.point},radius.value,signal,true)
    signal.throwIfAborted()
    let n=0
    const result=await rankFacilities(found,partial,targets=>{
      n+=targets.length
      message('자동차 도로 최단거리 계산 중 · '+n+' / '+found.length+'곳')
      return props.roads.paths(start.point,targets,signal,message,true)
    },signal)
    signal.throwIfAborted()
    emit('done',result,radius.value,start.accuracy)
  }catch(e){
    if(signal.aborted)return
    warning.value=e instanceof Error?e.message:'비교를 마치지 못했습니다.'
    focus()
  }finally{progress.value=''}
}
</script>
<template>
  <section class="check" aria-label="내 위치 도로 비교" @keydown.esc="emit('cancel')">
    <strong ref="heading" tabindex="-1">내 위치에서 {{question.term}}까지 · 자동차 도로 비교</strong>
    <p v-if="!token">브이월드 지도를 연결하면 이용할 수 있습니다. 위치를 요청하지 않았습니다.</p>
    <template v-else>
      <label>시설 검색 반경
        <select v-model.number="radius" :disabled="!!progress" @change="fix=undefined;warning=''">
          <option v-for="r in ranges" :key="r" :value="r">{{r.toLocaleString('ko-KR')}} m</option>
        </select>
      </label>
      <p v-if="!fix">브라우저에서 위치를 한 번 확인합니다. 이 단계에서는 시설을 조회하지 않습니다.</p>
      <p v-else>위치 확인 완료 · 예상 오차 반경 {{fix.accuracy}} m</p>
      <small>시설 조회 시 0.01도 단위로 넓힌 검색 영역과 시설 종류를 브이월드로 보냅니다. 대략적인 위치를 알 수 있습니다. 원본 좌표는 서버로 보내지 않고 도로망 계산은 이 기기에서 합니다.</small>
      <small>첫 비교 때 전국 도로망을 받습니다. 같은 출발 도로에서 반경 안의 명칭 검색 후보를 최대 90곳까지 비교합니다.</small>
      <small>{{question.term==='병원'?'진료 가능 여부는 별도로 확인하세요. 긴급 상황은 119입니다.':'재난별 적합성과 개방 여부는 확인할 수 없습니다. 현장 안내를 따르세요.'}}</small>
    </template>
    <p v-if="warning" role="alert">{{warning}}</p>
    <p v-if="progress" role="status">{{progress}}</p>
    <div class="examples">
      <template v-if="!progress">
        <button v-if="fix" class="primary" @click="calculate">시설 조회 및 도로 비교</button>
        <button v-else-if="token" class="primary" @click="locate">내 위치 확인</button>
        <button @click="emit('cancel',true)">질문 수정</button>
      </template>
      <button @click="emit('cancel')">취소</button>
    </div>
  </section>
</template>
<style scoped src="../../design/components/chat/SpatialChat.css"></style>
