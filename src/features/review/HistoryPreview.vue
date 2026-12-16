<script setup lang="ts">
import {computed,nextTick,ref,useId} from 'vue'
import {ChevronDown,Table2} from 'lucide-vue-next'
import type {ParcelTrack} from './parcelHistory'
import {selectionSummary} from './historySummary'

const props=defineProps<{picked:ReadonlySet<ParcelTrack>,rounds:number}>()
const open=ref(false),id=useId()
const panel=ref<HTMLElement>()
async function toggle(){
  open.value=!open.value
  if(!open.value)return
  await nextTick()
  panel.value?.scrollIntoView({block:'nearest'})
}
// 펼친 동안에만 모든 페이지의 선택을 집계한다.
const summary=computed(()=>selectionSummary(props.picked,props.rounds))
</script>

<template>
  <div ref="panel" class="preview">
    <button type="button" :aria-expanded="open" :aria-controls="id" @click="toggle">
      <Table2 aria-hidden="true"/>엑셀 미리보기<ChevronDown aria-hidden="true"/>
    </button>
    <div :id="id" v-show="open">
      <template v-if="open">
        <div class="scroll-table" tabindex="0" role="region" aria-label="회차별 저장 범위">
          <table aria-label="선택 회차 요약">
            <thead>
              <tr><th scope="col">회차</th><th scope="col">기록 항목 수</th><th scope="col">변화 건수</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in summary" :key="row.round">
                <th scope="row">{{row.round}}차</th>
                <td>{{row.groups.toLocaleString('ko-KR')}}</td>
                <td>{{row.total.toLocaleString('ko-KR')}}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>한 항목에서 여러 오류가 바뀌어도 기록 항목 수는 1개로 셉니다.</p>
      </template>
    </div>
  </div>
</template>

<style scoped src="../../design/components/review/HistoryPreview.css"></style>
