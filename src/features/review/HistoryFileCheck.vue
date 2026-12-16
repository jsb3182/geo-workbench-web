<script setup lang="ts">
import {computed,inject,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {ChevronLeft,ChevronRight,CircleCheck,FileSearch,FileSpreadsheet,LocateFixed,TriangleAlert} from 'lucide-vue-next'
import {webBudget} from '../snap/snap'
import {downloadFile} from '../snap/downloadFile'
import {changeSlice,historyMapKey} from './historyMap'
import type {ParcelTrack} from './parcelHistory'
import type {HistoryState} from './historySummary'
import {chooseFiles,differenceReasons,type CheckRequest,type Difference,type DifferenceFilter} from './historyFileCheck'
import type {DifferencePage,DifferenceRequest} from './historyDifferences'

const props=defineProps<{rows:{track:ParcelTrack}[],round:number,state:HistoryState,mapped:boolean,missing:boolean}>()
const emit=defineEmits<{jump:[face:number]}>()
const map=inject(historyMapKey)!
const input=ref<HTMLInputElement>(),result=ref<HTMLElement>()
const report=shallowRef<DifferencePage>()
const busy=ref<''|'검수'|'저장'|'조회'>(''),error=ref('')
const different=computed(()=>report.value?.total||report.value?.sections.some(s=>s.notice))
const number=new Intl.NumberFormat('ko-KR')
let worker:Worker|undefined,timer:number|undefined

function stop(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  busy.value=''
}
function clear(){
  stop()
  report.value=undefined
  error.value=''
}
// 검수 범위가 바뀌면 이전 결과와 진행 중인 파일 저장을 함께 버린다.
watch(()=>props.rows,clear)
onBeforeUnmount(stop)
function fail(message='검수를 중단했습니다. 파일을 다시 선택하세요.'){
  clear()
  error.value=message
}
function send(request:CheckRequest|DifferenceRequest){
  if(busy.value||!worker)return
  const current=worker
  busy.value='files' in request?'검수':'page' in request?'조회':'저장'
  timer=window.setTimeout(()=>{
    if(current===worker)fail(busy.value+' 시간이 초과됐습니다. 검수 범위를 줄여 다시 시도하세요.')
  },webBudget.timeout)
  try{current.postMessage(request)}catch{fail()}
}
function check(){
  const files=Array.from(input.value?.files??[])
  if(!files.length)return
  input.value!.value=''
  clear()
  try{chooseFiles(files)}catch(e){error.value=(e as Error).message;return}
  try{
    const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
    current.onmessage=({data}:MessageEvent<DifferencePage|Uint8Array|string|null>)=>{
      if(current!==worker)return
      if(!data||typeof data==='string'){fail(data||undefined);return}
      window.clearTimeout(timer)
      const initial=busy.value==='검수'
      busy.value=''
      if(data instanceof Uint8Array){
        const reason=report.value?.reason||'전체'
        downloadFile(data,props.round+'차-'+props.state+'-'+reason+'-검수차이.xlsx')
        return
      }
      report.value=data
      if(!data.total)stop()
      if(initial)nextTick(()=>result.value?.scrollIntoView({block:'nearest'}))
    }
    current.onerror=()=>{if(current===worker)fail()}
    const change=changeSlice(props.rows,props.round,props.state,map.resolve)
    send({change,files})
  }catch{fail()}
}
function filter(event:Event){
  send({reason:(event.target as HTMLSelectElement).value as DifferenceFilter,page:0})
}
function jump(item:Difference){
  const face=map.resolve(item)
  if(face!==undefined)emit('jump',face)
}
</script>

<template>
  <div class="check">
    <input ref="input" hidden type="file" multiple accept=".gpkg,.xlsx" aria-label="검수할 저장 파일" @change="check">
    <button v-if="busy==='검수'||busy==='저장'" type="button" @click="clear">{{busy}} 취소</button>
    <button v-else type="button" :disabled="!!busy||map.busy()" @click="input?.click()">
      <FileSearch aria-hidden="true"/>저장 파일 검수
    </button>
    <p v-if="busy==='검수'" role="status">파일과 전체 목록을 대조하고 있습니다.</p>
    <p v-else-if="busy==='저장'" role="status">조회한 차이 전체를 저장합니다. 취소하면 검수 결과도 닫힙니다.</p>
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
      <template v-if="report.total">
        <div class="tools">
          <label>차이 사유
            <select :value="report.reason" :disabled="!!busy" @change="filter">
              <option value="">전체 사유</option>
              <option v-for="reason in differenceReasons" :key="reason" :value="reason">{{reason}}</option>
            </select>
          </label>
          <p aria-live="polite">조회 {{number.format(report.matches)}}개 / 전체 {{number.format(report.total)}}개</p>
          <button type="button" :disabled="!!busy||!report.matches" @click="send({downloadDifferences:true})">
            <FileSpreadsheet aria-hidden="true"/>차이 엑셀 저장
          </button>
          <p v-if="report.matches">조회한 모든 페이지를 저장합니다.</p>
          <p v-else>이 사유에 해당하는 차이가 없습니다.</p>
        </div>
        <div v-for="(d,i) in report.visible" :key="i" class="difference">
          <b>{{d.source}} · {{d.reason}}</b>
          <p>{{d.title}}<template v-if="d.position"> · {{number.format(d.position)}}번째 항목</template></p>
          <p v-if="d.fileScope">파일 {{d.fileScope}}</p>
          <p v-if="d.expected!==undefined">화면 {{number.format(d.expected)}}건<template v-if="d.actual!==undefined"> → 파일 {{number.format(d.actual)}}건</template></p>
          <p v-else-if="d.actual!==undefined">파일 {{number.format(d.actual)}}건</p>
          <button v-if="map.resolve(d)!==undefined" type="button" :aria-label="d.reason+' '+d.title+' 지도 이동'"
            :disabled="!!busy" @click="jump(d)"><LocateFixed aria-hidden="true"/>지도 이동</button>
        </div>
        <div v-if="report.pages>1" class="pages">
          <button type="button" aria-label="이전 검수 차이" :disabled="!!busy||!report.page"
            @click="send({reason:report.reason,page:report.page-1})"><ChevronLeft aria-hidden="true"/></button>
          <span aria-live="polite">{{report.page+1}} / {{report.pages}}</span>
          <button type="button" aria-label="다음 검수 차이" :disabled="!!busy||report.page+1>=report.pages"
            @click="send({reason:report.reason,page:report.page+1})"><ChevronRight aria-hidden="true"/></button>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped src="../../design/components/review/HistoryFileCheck.css"></style>
