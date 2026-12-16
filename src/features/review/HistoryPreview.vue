<script setup lang="ts">
import {computed,nextTick,ref,useId,watch} from 'vue'
import {ChevronDown,Table2} from 'lucide-vue-next'
import type {ParcelTrack} from './parcelHistory'
import ChangeParcels from './ChangeParcels.vue'
import {historyStates,selectionSummary,type HistoryState} from './historySummary'

const props=defineProps<{tracks:ParcelTrack[],picked:ReadonlySet<ParcelTrack>,rounds:number}>()
const emit=defineEmits<{jump:[face:number]}>()
const active=ref<HistoryState>()
const trigger=ref<HTMLButtonElement>()
const open=ref(false),id=useId()
const expanded=ref(0)
const panel=ref<HTMLElement>()
// 선택을 바꿔도 펼쳐 둔 회차는 새 집계 결과를 읽는다.
const summary=computed(()=>selectionSummary(props.picked,props.rounds))
const detail=computed(()=>expanded.value?summary.value[expanded.value-1]:undefined)

watch(detail,row=>{
  if(active.value&&!row?.tally[active.value])active.value=undefined
})

function show(state:HistoryState,event:MouseEvent){
  trigger.value=event.currentTarget as HTMLButtonElement
  active.value=active.value===state?undefined:state
}
function closeList(){
  active.value=undefined
  trigger.value?.focus()
}
async function toggle(round?:number){
  active.value=undefined
  if(round===undefined){
    open.value=!open.value
    expanded.value=0
  }else expanded.value=expanded.value===round?0:round
  if(!open.value)return
  await nextTick()
  panel.value?.scrollIntoView({block:'nearest'})
}
</script>

<template>
  <div ref="panel" class="preview">
    <button class="show-preview" type="button" :aria-expanded="open" :aria-controls="id" @click="toggle()">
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
              <tr v-for="row in summary" :key="row.round" :class="{active:expanded===row.round}">
                <th scope="row">{{row.round}}차</th>
                <td>{{row.groups.toLocaleString('ko-KR')}}</td>
                <td>
                  <button class="show-round" type="button" :aria-expanded="expanded===row.round"
                    :aria-label="row.round+'차 변화 상세 '+row.total.toLocaleString('ko-KR')+'건'"
                    :aria-controls="id+'-detail'" @click="toggle(row.round)">
                    {{row.total.toLocaleString('ko-KR')}}<ChevronDown aria-hidden="true"/>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div :id="id+'-detail'" aria-live="polite">
          <div v-if="detail" class="breakdown" role="group" :aria-labelledby="id+'-round'">
            <strong :id="id+'-round'">{{detail.round}}차 변화 상세</strong>
            <dl>
              <div v-for="state in historyStates" :key="state" class="stat">
                <dt>
                  <button type="button" :disabled="!detail.tally[state]" :aria-expanded="active===state"
                    :aria-label="detail.round+'차 '+state+' 필지 보기 '+detail.tally[state].toLocaleString('ko-KR')+'건'"
                    :aria-controls="id+'-parcels'" @click="show(state,$event)">{{state}}</button>
                </dt>
                <dd>{{detail.tally[state].toLocaleString('ko-KR')}}건</dd>
              </div>
              <div class="total"><dt>합계</dt><dd>{{detail.total.toLocaleString('ko-KR')}}건</dd></div>
            </dl>
          </div>
        </div>
        <div :id="id+'-parcels'">
          <ChangeParcels v-if="active&&detail" :key="active" :tracks="tracks" :picked="picked" :round="detail.round"
            :state="active" @close="closeList" @jump="emit('jump',$event)"/>
        </div>
        <p v-if="detail&&!active&&detail.total">변화 유형을 누르면 해당 필지를 볼 수 있습니다.</p>
        <p v-else-if="!active">한 항목에서 여러 오류가 바뀌어도 기록 항목 수는 1개로 셉니다.</p>
      </template>
    </div>
  </div>
</template>

<style scoped src="../../design/components/review/HistoryPreview.css"></style>
