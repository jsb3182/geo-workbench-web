<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {CircleCheck,FileSpreadsheet,FolderOpen,MapPin,TriangleAlert,X} from 'lucide-vue-next'
import type {ChangeReport} from './changeReader'
import type {DistanceReport} from './distanceReader'
import type {createRoadClient} from '../roads/roadClient'
import type {CrossReport} from './distanceCross'
import DistanceCrossReview from './DistanceCrossReview.vue'
import DistancePreview from './DistancePreview.vue'

const props=defineProps<{roads:ReturnType<typeof createRoadClient>,token:string,existing?:number,blocked?:boolean}>()
const emit=defineEmits<{close:[],restore:[report:DistanceReport]}>()
const confirming=ref(false),cross=ref(false)
const crossReport=shallowRef<CrossReport>()
function restore(){
  const value=report.value
  if(!value?.coordinates||'filter' in value||value.issues.length||props.blocked)return
  if(props.existing&&!confirming.value){confirming.value=true;return}
  emit('restore',value)
}
const dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const report=shallowRef<DistanceReport|ChangeReport>()
const name=ref(''),busy=ref(false),error=ref(''),mapped=ref(false),selected=ref(0)
const preview=ref<InstanceType<typeof DistancePreview>>()
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1})
const distance=(value?:number)=>value===undefined?'—':format.format(value)
function delta(value?:number){
  if(value===undefined)return '—'
  // 잘못 입력한 증감을 반올림하면 오류 목록의 계산값과 똑같이 보일 수 있다.
  const magnitude=Math.abs(value)
  const amount=Number.isInteger(magnitude*10)?distance(magnitude):String(magnitude)
  return (value>0?'+':value<0?'−':'')+amount
}
let worker:Worker|undefined,timer:number|undefined

function stop(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  busy.value=false
}
function reset(){
  stop()
  confirming.value=false
  report.value=undefined
  crossReport.value=undefined
  mapped.value=false
  selected.value=0
  name.value=''
  error.value=''
}
function switchMode(next:boolean){
  if(cross.value===next)return
  reset()
  cross.value=next
}
function check(){
  const file=input.value?.files?.[0]
  if(!file)return
  input.value!.value=''
  inspect(file)
}
function inspect(file:File|File[]){
  reset()
  if(!Array.isArray(file))name.value=file.name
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
      else if(cross.value)crossReport.value=data.report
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
    <dialog ref="dialog" aria-labelledby="distance-review-title" :class="{mapped,loaded:report||cross}" @cancel.prevent="emit('close')">
      <div class="heading">
        <h2 id="distance-review-title" tabindex="-1" autofocus><FileSpreadsheet aria-hidden="true"/>거리표 엑셀 검수</h2>
        <button type="button" aria-label="검수 닫기" @click="emit('close')"><X aria-hidden="true"/></button>
      </div>
      <div class="review-mode" role="group" aria-label="검수 방식">
        <button type="button" :aria-pressed="!cross" @click="switchMode(false)">파일 1개 검수</button>
        <button type="button" :aria-pressed="cross" @click="switchMode(true)">3개 파일 교차 검수</button>
      </div>
      <DistanceCrossReview v-if="cross" :roads="roads" class="body" :report="crossReport" :busy="busy" :error="error" @check="inspect" @reset="reset" @mapped="mapped=$event"/>
      <div v-else class="body">
        <div class="file">
          <div>
            <b v-if="name" :title="name">{{name}}</b>
            <strong v-else>거리 비교표나 변화표를 선택하세요.</strong>
            <p>{{name?'파일을 바꾸면 이전 결과가 사라집니다.':'번호와 건수를 확인하고 변화표는 증감과 변화 유형까지 검사합니다.'}}</p>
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
            <template v-if="'filter' in report">
              <span>변화 유형 {{report.filter}}</span>
              <span>저장 {{report.rows.length}} / {{report.expected}}곳 · 전체 {{report.total}}곳</span>
            </template>
            <template v-else>
              <span>목적지 {{report.rows.length}} / {{report.expected}}곳</span>
              <span>도로 연결 {{report.connected}} / {{report.expectedConnected}}곳</span>
            </template>
            <span>{{report.coordinates?'좌표 포함':'좌표 미포함'}}</span>
          </div>
          <ul v-if="report.issues.length" aria-label="검수 오류" tabindex="0">
            <li v-for="(issue,i) in report.issues" :key="i">{{issue}}</li>
          </ul>
          <div class="origin">
            <div><strong>출발 {{report.start.number}}번 · {{report.start.name}}</strong><p>{{report.start.address}}</p></div>
            <span>{{report.sort}}</span>
          </div>
          <template v-if="'filter' in report">
            <p v-if="report.issues.length">표시된 엑셀 행과 비교 기준을 확인한 뒤 파일을 다시 선택하세요.</p>
            <p v-else>변화표에 저장된 내용만 대조했습니다. 복원하려면 좌표를 포함한 거리 비교표를 여세요.</p>
            <div class="scroll-table" v-if="report.rows.length" tabindex="0">
              <table class="changes" aria-label="거리 변화표 검수 결과">
                <thead>
                  <tr>
                    <th scope="col">엑셀 행</th><th scope="col">지도 번호 · 목적지</th>
                    <th scope="col">도로 거리(m)</th><th scope="col">증감(m)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in report.rows" :key="row.line" :aria-invalid="row.invalid">
                    <td>{{row.line}}<small v-if="row.invalid">확인</small></td>
                    <th scope="row">
                      {{row.number||'—'}}번 · {{row.name||'이름 없음'}}
                      <small>{{row.address}}</small>
                    </th>
                    <td>
                      <div>저장 {{row.saved===undefined?row.before||'—':distance(row.saved)}}</div>
                      <div>현재 {{row.road===undefined?row.after||'—':distance(row.road)}}</div>
                    </td>
                    <td><b>{{delta(row.delta)}}</b><small>{{row.kind||'유형 없음'}}</small></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <template v-else>
            <div v-if="!report.issues.length&&report.coordinates" class="restore">
              <template v-if="confirming">
                <p role="alert">기존 관심 장소 {{existing}}곳과 출발지·도착지 설정을 지우고 엑셀의 {{report.rows.length+1}}곳과 출발지로 바꿀까요?</p>
                <div class="buttons">
                  <button type="button" @click="emit('close')">기존 목록 유지</button>
                  <button type="button" class="primary" @click="restore">목록 교체</button>
                </div>
              </template>
              <template v-else>
                <p v-if="blocked">진행 중인 분석을 마친 뒤 복원할 수 있습니다.</p>
                <p v-else>복원한 뒤 ‘재계산 비교’를 누르면 도로 거리를 다시 계산합니다.</p>
                <p v-if="token">지도 미리보기와 복원 시 브이월드 배경지도를 불러옵니다.</p>
                <p v-else>배경지도 없이 목록만 복원합니다.</p>
                <div class="buttons">
                  <button v-if="token" type="button" @click="mapped=!mapped;selected=0"><MapPin aria-hidden="true"/>{{mapped?'지도 닫기':'지도에서 보기'}}</button>
                  <button type="button" class="primary" :disabled="blocked" @click="restore">관심 장소 복원</button>
                </div>
              </template>
            </div>
            <p v-else-if="report.issues.length">엑셀에서 표시된 행을 확인한 뒤 파일을 다시 선택하세요.</p>
            <p v-else>지도에서 보거나 복원하려면 원래 거리 비교표에서 ‘좌표 포함’을 선택해 다시 저장하세요.</p>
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
        </template>
      </div>
      <div class="privacy">XLSX · {{cross?'파일당 ':''}}최대 1MB <span>파일은 이 브라우저에서만 검사합니다.</span></div>
    </dialog>
  </Teleport>
</template>
<style scoped src="../../design/components/map/DistanceReview.css"></style>
