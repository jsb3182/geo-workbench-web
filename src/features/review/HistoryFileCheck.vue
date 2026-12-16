<script setup lang="ts">
import {computed,inject,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {ChevronLeft,ChevronRight,CircleCheck,FileSearch,TriangleAlert} from 'lucide-vue-next'
import {webBudget} from '../snap/snap'
import {changeSlice,historyMapKey} from './historyMap'
import type {ParcelTrack} from './parcelHistory'
import type {HistoryState} from './historySummary'
import {chooseFiles,type CheckReport,type CheckRequest} from './historyFileCheck'

const props=defineProps<{rows:{track:ParcelTrack}[],round:number,state:HistoryState,mapped:boolean,missing:boolean}>()
const map=inject(historyMapKey)!
const input=ref<HTMLInputElement>(),result=ref<HTMLElement>()
const report=shallowRef<CheckReport>()
const busy=ref(false),error=ref(''),page=ref(0),size=5
const different=computed(()=>report.value?.differences.length||report.value?.sections.some(s=>s.notice))
const visible=computed(()=>report.value?.differences.slice(page.value*size,(page.value+1)*size))
const pages=computed(()=>Math.ceil((report.value?.differences.length??0)/size))
const number=new Intl.NumberFormat('ko-KR')
let worker:Worker|undefined,timer:number|undefined

function stop(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  busy.value=false
}
function clear(){
  stop()
  report.value=undefined
  error.value=''
  page.value=0
}
// 선택 범위가 바뀐 뒤에는 늦게 도착한 이전 검수 결과를 표시하지 않는다.
watch(()=>props.rows,clear)
onBeforeUnmount(stop)
function check(){
  const files=Array.from(input.value?.files??[])
  if(!files.length)return
  input.value!.value=''
  clear()
  try{chooseFiles(files)}catch(e){error.value=(e as Error).message;return}
  function fail(message='파일을 검수하지 못했습니다. 저장한 자료를 다시 확인하세요.'){
    stop()
    error.value=message
  }
  try{
    busy.value=true
    const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
    current.onmessage=({data}:MessageEvent<CheckReport|string|null>)=>{
      if(current!==worker)return
      if(!data||typeof data==='string'){fail(data||undefined);return}
      stop()
      report.value=data
      nextTick(()=>result.value?.scrollIntoView({block:'nearest'}))
    }
    current.onerror=()=>{if(current===worker)fail()}
    timer=window.setTimeout(()=>{if(current===worker)fail('검수 시간이 초과됐습니다. 선택 범위를 줄여 다시 저장하세요.')},webBudget.timeout)
    const change=changeSlice(props.rows,props.round,props.state,map.resolve)
    current.postMessage({change,files} satisfies CheckRequest)
  }catch{fail()}
}
</script>

<template>
  <div class="check">
    <input ref="input" hidden type="file" multiple accept=".gpkg,.xlsx" aria-label="검수할 저장 파일" @change="check">
    <button v-if="busy" type="button" @click="clear">검수 취소</button>
    <button v-else type="button" :disabled="map.busy()" @click="input?.click()">
      <FileSearch aria-hidden="true"/>저장 파일 검수
    </button>
    <p v-if="busy" role="status">파일과 전체 목록을 대조하고 있습니다.</p>
    <p v-else-if="mapped&&missing">저장한 GeoPackage와 엑셀을 함께 선택하세요. 파일당 최대 20MB입니다.</p>
    <p v-else>{{mapped?'필지 GeoPackage 파일을':'도형 없음 엑셀 파일을'}} 선택하세요. 최대 20MB입니다.</p>
    <p v-if="error" role="alert">{{error}}</p>
    <section v-if="report" ref="result" aria-label="저장 파일 검수 결과">
      <strong role="status" :class="{warn:different}">
        <TriangleAlert v-if="different" aria-hidden="true"/><CircleCheck v-else aria-hidden="true"/>
        {{round}}차 {{state}} · {{different?'차이 발견':'검수 일치'}}
      </strong>
      <p>화면 → 파일 순서입니다.</p>
      <div v-for="s in report.sections" :key="s.source" class="part">
        <b>{{s.source}}</b> <span v-if="s.notice" class="warn">{{s.notice}}</span>
        <p>항목 {{number.format(s.expected)}}개 → {{number.format(s.actual)}}개</p>
        <p>건수 {{number.format(s.expectedCount)}}건 → {{number.format(s.actualCount)}}건</p>
        <div v-for="(n,reason) in s.counts" :key="reason" class="warn">{{reason}} {{number.format(n!)}}개</div>
      </div>
      <template v-if="report.differences.length">
        <div v-for="(d,i) in visible" :key="i" class="difference">
          <b>{{d.source}} · {{d.reason}}</b>
          <p>{{d.title}}<template v-if="d.position"> · {{number.format(d.position)}}번째 항목</template></p>
          <p v-if="d.fileScope">파일 {{d.fileScope}}</p>
          <p v-if="d.expected!==undefined">화면 {{number.format(d.expected)}}건<template v-if="d.actual!==undefined"> → 파일 {{number.format(d.actual)}}건</template></p>
        </div>
        <div v-if="pages>1" class="pages">
          <button type="button" aria-label="이전 검수 차이" :disabled="!page" @click="page--"><ChevronLeft aria-hidden="true"/></button>
          <span aria-live="polite">{{page+1}} / {{pages}}</span>
          <button type="button" aria-label="다음 검수 차이" :disabled="page+1>=pages" @click="page++"><ChevronRight aria-hidden="true"/></button>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped src="../../design/components/review/HistoryFileCheck.css"></style>
