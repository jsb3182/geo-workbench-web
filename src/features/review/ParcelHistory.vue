<script setup lang="ts">
import {computed,nextTick,onMounted,ref,shallowRef,useId,watch} from 'vue'
import {ChevronDown,ChevronLeft,ChevronRight,Download,ListChecks,LocateFixed,Undo2} from 'lucide-vue-next'
import type {ParcelTrack} from './parcelHistory'
import HistoryPreview from './HistoryPreview.vue'
import {changePicked,countNew,emptySelection,selectMatches,undoSelection,type HistorySelection} from './historySelection'

const props=defineProps<{tracks:ParcelTrack[],rounds:number,startRow?:number,busy:boolean}>()
const emit=defineEmits<{jump:[face:number],save:[tracks:ParcelTrack[]]}>()
const selection=defineModel<HistorySelection>('selection',{required:true})
const picked=computed(()=>selection.value.picked)
const summaryId=useId(),undoId=useId()
const bulkButton=ref<HTMLButtonElement>(),undoButton=ref<HTMLButtonElement>(),resetButton=ref<HTMLButtonElement>()
const onlyPicked=ref(false)
const query=ref(props.startRow?.toString()??''),missing=ref(false),recurring=ref(false)
const search=computed(()=>query.value.trim())
const invalid=computed(()=>!!search.value&&(!/^[1-9]\d*$/.test(search.value)||!Number.isSafeInteger(Number(search.value))))
const matches=computed(()=>{
  if(invalid.value)return []
  const row=Number(search.value),noShape=missing.value,again=recurring.value
  const chosen=onlyPicked.value?picked.value:undefined
  if(!row&&!noShape&&!again&&!chosen)return props.tracks
  return props.tracks.filter(t=>(!row||row===t.row)&&(!noShape||t.face===undefined)&&
    (!again||t.counts.재발>0)&&(!chosen||chosen.has(t)))
})
const available=computed(()=>countNew(selection.value,matches.value))
const size=5,page=ref(0)
const visible=computed(()=>matches.value.slice(page.value*size,(page.value+1)*size))
const expanded=shallowRef<ParcelTrack>()
const inView=computed(()=>visible.value.filter(t=>picked.value.has(t)).length)
const pagePicked=computed(()=>!!inView.value&&inView.value===visible.value.length)
const totals=computed(()=>{
  let missing=0,changes=0
  for(const track of picked.value){
    if(track.face===undefined)missing++
    for(const count of Object.values(track.counts))changes+=count
  }
  return {missing,changes}
})
function toggle(items:ParcelTrack[],remove:boolean){
  if(!props.busy)selection.value=changePicked(selection.value,items,remove)
}
async function selectAll(){
  if(props.busy||!available.value)return
  selection.value=selectMatches(selection.value,matches.value)
  await nextTick()
  undoButton.value?.focus()
}
async function undo(){
  if(props.busy||!selection.value.batch.size)return
  selection.value=undoSelection(selection.value)
  await nextTick()
  if(available.value)bulkButton.value?.focus()
  else resetButton.value?.focus()
}
function save(){
  // 화면에 가려진 선택도 포함하고, 누른 순서와 무관하게 원본 행 순으로 저장한다.
  if(!props.busy&&picked.value.size)emit('save',props.tracks.filter(t=>picked.value.has(t)))
}
const list=ref<HTMLElement>()
onMounted(()=>{
  if(props.startRow){
    expanded.value=matches.value[0]
    list.value?.querySelector('button')?.focus()
  }
})
function reset(){
  query.value=''
  missing.value=recurring.value=onlyPicked.value=false
  page.value=0
  expanded.value=undefined
}
watch(()=>props.tracks,reset)
// 선택 내역을 확인할 때는 직전 검색이나 필터에 가려진 항목도 보여 준다.
watch(onlyPicked,only=>{
  if(only){
    query.value=''
    missing.value=recurring.value=false
  }
})
watch([query,missing,recurring,onlyPicked],()=>{page.value=0;expanded.value=undefined})
watch(page,()=>expanded.value=undefined)
watch(picked,value=>{
  if(!value.size)onlyPicked.value=false
  if(onlyPicked.value){
    page.value=Math.min(page.value,Math.max(0,Math.ceil(matches.value.length/size)-1))
    if(expanded.value&&!value.has(expanded.value))expanded.value=undefined
  }
})

function title(track:ParcelTrack){
  if(track.row!==undefined)return '원본 '+track.row+'행'
  const {sheet,group,kind}=track.events[0].item
  return [sheet,group&&group+'번 그룹',kind].filter(Boolean).join(' / ')
}
</script>

<template>
  <section aria-label="필지별 오류 이력" class="tracks">
    <div class="lookup">
      <label>원본 행 찾기
        <input v-model="query" type="search" inputmode="numeric" maxlength="32" placeholder="예) 3" :aria-invalid="invalid">
      </label>
      <button ref="resetButton" @click="reset">조회 초기화</button>
    </div>
    <div class="options">
      <label><input type="checkbox" v-model="recurring">재발만</label>
      <label><input type="checkbox" v-model="missing">도형 없음만</label>
    </div>
    <div class="selection-tools" role="group" aria-label="조회 결과 선택">
      <p :id="summaryId" class="summary" role="status">
        <template v-if="invalid">원본 행 번호를 확인하세요.</template>
        <template v-else-if="matches.length">
          <strong>조회 결과 {{matches.length.toLocaleString()}}개</strong>
          <span>{{available?available.toLocaleString()+'개 추가 가능':'모두 선택됨'}}</span>
        </template>
        <template v-else>조건에 맞는 이력이 없습니다.</template>
      </p>
      <button v-if="available||!matches.length||!selection.batch.size" ref="bulkButton" class="bulk" :aria-describedby="summaryId" :disabled="busy||!available" @click="selectAll">
        <ListChecks aria-hidden="true"/>조회 결과 전체 선택
      </button>
      <div v-if="selection.batch.size" class="undo">
        <span :id="undoId">취소 대상 {{selection.batch.size.toLocaleString()}}개</span>
        <button ref="undoButton" :aria-describedby="undoId" :disabled="busy" @click="undo">
          <Undo2 aria-hidden="true"/>일괄 선택 취소
        </button>
      </div>
      <div class="choices">
        <button :disabled="busy||!visible.length" @click="toggle(visible,pagePicked)">{{pagePicked?'현재 페이지 해제':'현재 페이지 선택'}}</button>
        <button :disabled="busy||!picked.size" @click="selection=emptySelection()">전체 선택 해제</button>
      </div>
    </div>
    <div ref="list" v-if="matches.length">
      <div v-for="track in visible" :key="track.row??title(track)" class="entry">
        <div class="track-row">
          <label class="pick">
            <input type="checkbox" :aria-label="title(track)+' 이력 선택'" :checked="picked.has(track)" :disabled="busy"
              @change="toggle([track],picked.has(track))">
          </label>
          <button class="track-title" :aria-label="title(track)" :aria-expanded="expanded===track" @click="expanded=expanded===track?undefined:track">
            <ChevronDown/>
            <span>{{title(track)}}
              <small v-if="track.face===undefined">도형 없음</small>
              <small v-if="track.counts.재발" class="again">재발 {{track.counts.재발.toLocaleString()}}건</small>
            </span>
          </button>
          <button v-if="track.face!==undefined" :aria-label="'필지 이력에서 '+title(track)+' 지도 이동'" @click="emit('jump',track.face)">
            <LocateFixed/>지도
          </button>
        </div>
        <ul v-if="expanded===track" :aria-label="title(track)+' 변화'">
          <li v-for="({round,item},n) in track.events" :key="n">
            <span>{{round}}차</span>
            <strong :class="{again:item.state==='재발'}">{{item.state}}</strong>
            <span>{{item.kind}}<template v-if="item.count>1"> {{item.count.toLocaleString()}}건</template></span>
          </li>
        </ul>
      </div>
    </div>
    <div v-if="matches.length>size" class="pages">
      <button aria-label="이전 필지 이력" :disabled="!page" @click="page--"><ChevronLeft/></button>
      <span aria-live="polite">{{page+1}} / {{Math.ceil(matches.length/size)}}</span>
      <button aria-label="다음 필지 이력" :disabled="(page+1)*size>=matches.length" @click="page++"><ChevronRight/></button>
    </div>
    <div class="picked">
      <div class="picked-head">
        <strong role="status">선택 {{picked.size.toLocaleString()}}개</strong>
        <label><input type="checkbox" v-model="onlyPicked" :disabled="!picked.size">선택 이력만</label>
      </div>
      <p v-if="picked.size">도형 없음 {{totals.missing.toLocaleString()}}개 · 변화 {{totals.changes.toLocaleString()}}건</p>
      <p v-if="picked.size>inView">현재 목록 밖의 선택 {{(picked.size-inView).toLocaleString()}}개도 포함합니다.</p>
      <HistoryPreview v-if="picked.size" :picked="picked" :rounds="rounds"/>
      <button class="save-picked" :disabled="busy||!picked.size" @click="save"><Download/>선택 이력 엑셀 저장</button>
      <p>체크한 항목의 모든 회차를 저장합니다.</p>
    </div>
  </section>
</template>

<style scoped src="../../design/components/review/ParcelHistory.css"></style>
