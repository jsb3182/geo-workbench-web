<script setup lang="ts">
import {computed,onMounted,ref,shallowRef,watch} from 'vue'
import {ChevronDown,ChevronLeft,ChevronRight,Download,LocateFixed} from 'lucide-vue-next'
import type {ParcelTrack} from './parcelHistory'

const props=defineProps<{tracks:ParcelTrack[],startRow?:number,busy:boolean}>()
const emit=defineEmits<{jump:[face:number],save:[tracks:ParcelTrack[]]}>()
const picked=defineModel<Set<ParcelTrack>>('picked',{required:true})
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
  const next=new Set(picked.value)
  for(const item of items){
    if(remove)next.delete(item)
    else next.add(item)
  }
  picked.value=next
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
      <button @click="reset">조회 초기화</button>
    </div>
    <div class="options">
      <label><input type="checkbox" v-model="recurring">재발만</label>
      <label><input type="checkbox" v-model="missing">도형 없음만</label>
    </div>
    <p role="status">{{invalid?'원본 행 번호를 확인하세요.':matches.length?'조회 결과 '+matches.length.toLocaleString()+'개':'조건에 맞는 이력이 없습니다.'}}</p>
    <div class="choices">
      <button :disabled="busy||!visible.length" @click="toggle(visible,pagePicked)">{{pagePicked?'현재 페이지 해제':'현재 페이지 선택'}}</button>
      <button :disabled="busy||!picked.size" @click="picked=new Set()">전체 선택 해제</button>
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
      <button class="save-picked" :disabled="busy||!picked.size" @click="save"><Download/>선택 이력 엑셀 저장</button>
      <p>체크한 항목의 모든 회차를 저장합니다.</p>
    </div>
  </section>
</template>

<style scoped>
.tracks{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-wrap:anywhere}
.lookup,.track-row,.options,.pages,.choices,.picked-head{display:flex;align-items:center;gap:8px}
.lookup{align-items:end}
.lookup label{flex:1;display:grid;gap:4px;min-width:0;font-weight:600}
button,input{margin:0;min-height:36px;font-size:13px;padding:4px 8px}
input{font-weight:400}
.options{gap:16px}
.options label,.picked label,.pick{display:flex;align-items:center;gap:4px;min-height:28px;cursor:pointer}
.tracks input[type=checkbox]{padding:0;width:17px;height:17px;min-height:0;accent-color:var(--action)}
.pick{align-self:stretch;justify-content:center;min-width:24px}
.choices button{flex:1;padding-inline:4px}
.entry:has(.pick input:checked){background:var(--selected)}
.picked{display:grid;gap:4px;background:var(--surface);padding:8px}
.picked-head{justify-content:space-between}
.save-picked:enabled{color:var(--paper);background:var(--action)}
.entry{border-bottom:1px solid var(--edge);padding:4px 0}
.track-title{flex:1;border:0;padding-inline:4px;white-space:normal;text-align:left;justify-content:start}
.track-title span{min-width:0}
.track-title svg{flex:none}
.track-title[aria-expanded=true]{color:var(--action)}
.track-title[aria-expanded=true] svg{transform:rotate(180deg)}
p,small{margin:0;font-size:13px;color:var(--secondary)}
small{display:inline-block;margin-left:8px;font-weight:400;white-space:nowrap}
.again{color:var(--issue-new);font-weight:600}
ul{margin:4px 0;padding:4px 8px;background:var(--surface);list-style:none;max-height:240px;overflow:auto}
li{display:grid;grid-template-columns:36px 56px 1fr;gap:4px;padding:4px 0}
.pages{justify-content:center}
@media(pointer:coarse){button,input[type=search],.options label,.picked label{min-height:44px}.pick{min-width:32px}}
</style>
