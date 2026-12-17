<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {CircleCheck,FileSpreadsheet,FolderOpen,MapPin,TriangleAlert,X} from 'lucide-vue-next'
import type {DistanceReport} from './distanceReader'
import DistancePreview from './DistancePreview.vue'

defineProps<{token:string}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const report=shallowRef<DistanceReport>()
const name=ref(''),busy=ref(false),error=ref(''),mapped=ref(false),selected=ref(0)
const preview=ref<InstanceType<typeof DistancePreview>>()
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1})
const distance=(value?:number)=>value===undefined?'—':format.format(value)
let worker:Worker|undefined,timer:number|undefined

function stop(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  busy.value=false
}
function check(){
  const file=input.value?.files?.[0]
  if(!file)return
  input.value!.value=''
  stop()
  report.value=undefined
  mapped.value=false
  selected.value=0
  name.value=file.name
  error.value=''
  busy.value=true
  const fail=()=>{
    stop()
    error.value='검수를 마치지 못했습니다. 파일을 다시 선택하세요.'
  }
  try{
    const current=worker=new Worker(new URL('./distanceReview.worker.ts',import.meta.url),{type:'module'})
    current.onmessage=({data})=>{
      if(worker!==current)return
      stop()
      if(data.error)error.value=data.error
      else report.value=data.report
    }
    current.onerror=()=>{if(worker===current)fail()}
    timer=window.setTimeout(()=>{if(worker===current)fail()},15000)
    current.postMessage(file)
  }catch{fail()}
}
onMounted(()=>dialog.value!.showModal())
onBeforeUnmount(()=>{
  stop()
  dialog.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="distance-review-title" :class="{mapped,loaded:report}" @cancel.prevent="emit('close')">
      <div class="heading">
        <h2 id="distance-review-title" tabindex="-1" autofocus><FileSpreadsheet aria-hidden="true"/>거리표 엑셀 검수</h2>
        <button type="button" aria-label="검수 닫기" @click="emit('close')"><X aria-hidden="true"/></button>
      </div>
      <div class="body">
        <div class="file">
          <div>
            <b v-if="name" :title="name">{{name}}</b>
            <strong v-else>저장한 거리 비교표를 선택하세요.</strong>
            <p>{{name?'파일을 바꾸면 이전 결과가 사라집니다.':'순서와 지도 번호의 누락·중복, 목적지 수와 도로 연결 수를 확인합니다.'}}</p>
          </div>
          <input ref="input" type="file" accept=".xlsx" hidden aria-label="거리표 엑셀 파일" @change="check"/>
          <button type="button" :class="{primary:!report}" @click="input?.click()"><FolderOpen aria-hidden="true"/>{{name?'파일 바꾸기':'엑셀 선택'}}</button>
        </div>
        <p v-if="error" role="alert">{{error}}</p>
        <p v-else-if="busy" role="status">두 시트를 대조하고 있습니다.</p>
        <template v-else-if="report">
          <div class="summary" :class="{invalid:report.issues.length}" role="status">
            <strong v-if="report.issues.length"><TriangleAlert aria-hidden="true"/>확인 필요 {{report.issues.length}}건</strong>
            <strong v-else><CircleCheck aria-hidden="true"/>검수 통과</strong>
            <span>목적지 {{report.rows.length}} / {{report.expected}}곳</span>
            <span>도로 연결 {{report.connected}} / {{report.expectedConnected}}곳</span>
            <span>{{report.coordinates?'좌표 포함':'좌표 미포함'}}</span>
          </div>
          <ul v-if="report.issues.length" aria-label="검수 오류" tabindex="0">
            <li v-for="issue in report.issues" :key="issue">{{issue}}</li>
          </ul>
          <div class="origin">
            <div><strong>출발 {{report.start.number}}번 · {{report.start.name}}</strong><p>{{report.start.address}}</p></div>
            <span>{{report.sort}}</span>
          </div>
          <div v-if="!report.issues.length&&report.coordinates&&token" class="map-choice">
            <p>지도에는 저장한 위치만 표시합니다. 배경지도는 브이월드에서 불러옵니다.</p>
            <button type="button" class="primary" @click="mapped=!mapped;selected=0"><MapPin aria-hidden="true"/>{{mapped?'지도 닫기':'지도에서 보기'}}</button>
          </div>
          <p v-else-if="report.issues.length">엑셀에서 표시된 행을 확인한 뒤 파일을 다시 선택하세요.</p>
          <p v-else-if="!report.coordinates">지도에서 보려면 원래 거리 비교표에서 ‘좌표 포함’을 선택해 다시 저장하세요.</p>
          <p v-else>지도에서 보려면 브이월드 지도를 연결하세요.</p>
          <div class="results">
            <DistancePreview v-if="mapped" ref="preview" :report="report" :token="token" @select="n=>selected=n"/>
            <div class="scroll-table" v-if="report.rows.length" tabindex="0">
              <table aria-label="저장한 거리 비교표">
                <thead><tr><th scope="col">순서</th><th scope="col">지도 번호 · 목적지</th><th scope="col">직선(m)</th><th scope="col">도로(m)</th></tr></thead>
                <tbody>
                  <tr v-for="row in report.rows" :key="row.line" :class="{selected:mapped&&selected===row.number}">
                    <td>{{row.order||'—'}}</td>
                    <th scope="row">
                      <button v-if="mapped" type="button" :aria-pressed="selected===row.number" @click="preview?.focus(row.number)">{{row.number}}번 · {{row.name}}</button>
                      <span v-else>{{row.number||'—'}}번 · {{row.name||'이름 없음'}}</span>
                      <small>{{row.address}}</small>
                      <small v-if="row.status!=='연결'">{{row.status}}</small>
                    </th>
                    <td>{{distance(row.direct)}}</td><td>{{distance(row.road)}}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>
      </div>
      <div class="privacy">XLSX · 최대 1MB <span>파일은 이 브라우저에서만 검사합니다.</span></div>
    </dialog>
  </Teleport>
</template>
<style scoped src="../../design/components/map/DistanceReview.css"></style>
