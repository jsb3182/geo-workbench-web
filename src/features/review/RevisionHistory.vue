<script setup lang="ts">
import {computed,ref,shallowRef,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,LocateFixed} from 'lucide-vue-next'
import type {Revision,HistoryState} from './revisionHistory'
import ParcelHistory from './ParcelHistory.vue'
import {parcelHistory,type ParcelTrack} from './parcelHistory'
import {emptySelection,type HistorySelection} from './historySelection'
import type {ParcelSelection} from './useGroupReview'

const props=defineProps<{steps:Revision[],busy:boolean,parcels?:ParcelSelection}>()
const emit=defineEmits<{select:[parcels:ParcelSelection],save:[tracks?:ParcelTrack[]],clear:[],collapse:[],jump:[face:number]}>()
// 보기 방식을 바꿔도 같은 항목을 가리키도록 이력과 선택을 함께 유지한다.
const tracks=computed(()=>props.parcels?.tracks??parcelHistory(props.steps))
const selection=shallowRef(props.parcels?.selection??emptySelection())
function select(value:HistorySelection){
  selection.value=value
  emit('select',{tracks:tracks.value,selection:value})
}
const number=ref(props.steps.length),filter=ref<HistoryState|''>('')
const confirming=ref(false),page=ref(0)
const byParcel=ref(false),startRow=ref<number>()
function toggleHistory(event:Event){
  confirming.value=false
  if(!(event.target as HTMLDetailsElement).open)emit('collapse')
}
function showParcels(row?:number){
  startRow.value=row
  byParcel.value=true
}
const size=5
const step=computed(()=>props.steps[number.value-1])
const matches=computed(()=>filter.value?step.value.items.filter(i=>i.state===filter.value):step.value.items)
const visible=computed(()=>matches.value.slice(page.value*size,(page.value+1)*size))
watch(()=>props.steps,()=>{
  number.value=props.steps.length
  filter.value=''
  page.value=0
  selection.value=props.parcels?.selection??emptySelection()
})
watch([number,filter],()=>page.value=0)
watch([number,filter,byParcel,()=>props.busy],()=>confirming.value=false)
</script>

<template>
  <details aria-label="수정 이력" @toggle="toggleHistory">
    <summary>수정 이력 {{steps.length}}회 <span>최근 재발 {{steps[steps.length-1].counts.재발.toLocaleString()}}건</span></summary>
    <div class="history">
      <div class="row modes" role="group" aria-label="이력 보기 방식">
        <button :aria-pressed="!byParcel" @click="byParcel=false">회차별 보기</button>
        <button :aria-pressed="byParcel" @click="!byParcel&&showParcels()">필지별 보기</button>
      </div>
      <ParcelHistory v-if="byParcel" :selection="selection" @update:selection="select" :tracks="tracks" :rounds="steps.length" :start-row="startRow" :busy="busy"
        @jump="face=>emit('jump',face)" @save="emit('save',$event)"/>
      <template v-else>
        <div class="row">
          <label>비교 회차
            <select aria-label="비교 회차" v-model.number="number">
              <option v-for="n in steps.length" :key="n" :value="n">{{n}}차</option>
            </select>
          </label>
          <label>변화 유형
            <select aria-label="변화 유형" v-model="filter">
              <option value="">전체</option>
              <option v-for="(_,state) in step.counts" :key="state">{{state}}</option>
            </select>
          </label>
        </div>
        <div role="status" class="totals">
          <strong>{{number===1?'기준':(number-1)+'차'}} → {{number}}차 · 현재 오류 {{step.total.toLocaleString()}}건</strong>
          <span v-for="(count,state) in step.counts" :key="state" :class="{again:state==='재발'&&count}">{{state}} {{count.toLocaleString()}}건</span>
        </div>
        <p v-if="step.counts['확인 필요']">번호가 잘못됐거나 행이 누락돼 전후를 판단하기 어려운 항목은 ‘확인 필요’로 표시합니다.</p>
        <ul v-if="matches.length" aria-label="회차별 오류">
          <li v-for="(item,index) in visible" :key="index">
            <div>
              <strong :class="{again:item.state==='재발'}">{{item.state}}</strong> · {{item.kind}}<template v-if="item.count>1"> {{item.count.toLocaleString()}}건</template>
              <p>{{item.sheet}}<template v-if="item.group"> / {{item.group}}번 그룹</template><button v-if="item.row" class="open" :aria-label="'원본 '+item.row+'행 이력 열기'" @click="showParcels(item.row)">원본 {{item.row}}행</button></p>
            </div>
            <button v-if="item.face!==undefined" :aria-label="'이력에서 원본 '+item.row+'행 보기'" @click="emit('jump',item.face)"><LocateFixed/>지도</button>
          </li>
        </ul>
        <p v-else>{{filter?'해당 유형의 오류가 없습니다.':'비교할 오류가 없습니다.'}}</p>
        <div v-if="matches.length>size" class="row pages">
          <button :disabled="page===0" aria-label="이력 이전 페이지" @click="page--"><ChevronLeft/></button>
          <span aria-live="polite">{{page+1}} / {{Math.ceil(matches.length/size)}}</span>
          <button :disabled="(page+1)*size>=matches.length" aria-label="이력 다음 페이지" @click="page++"><ChevronRight/></button>
        </div>
      </template>
      <template v-if="confirming">
        <p role="alert">수정 이력과 검토 표시를 모두 지우고 처음 기준으로 돌아갑니다. 되돌릴 수 없습니다.</p>
        <div class="row">
          <button @click="confirming=false">취소</button>
          <button :disabled="busy" @click="emit('clear')">이력 삭제 확인</button>
        </div>
      </template>
      <template v-else>
        <p><strong>전체 저장</strong>은 선택하지 않은 항목도 포함합니다. 탭을 닫기 전에 저장하세요. <a :href="'guides/spatial-analysis/#'+(byParcel?'selected-history':'revision-history')" target="_blank" rel="noopener noreferrer">{{byParcel?'저장 범위':'판정 기준'}}</a></p>
        <div class="row">
          <button :disabled="busy" @click="emit('save')"><Download/>수정 이력 엑셀 저장</button>
          <button :disabled="busy" @click="confirming=true">이력 지우기</button>
        </div>
      </template>
    </div>
  </details>
</template>

<style scoped src="../../design/components/review/RevisionHistory.css"></style>
