<script setup lang="ts">
import {computed,onMounted,ref,shallowRef,watch} from 'vue'
import {ChevronDown,ChevronLeft,ChevronRight,LocateFixed} from 'lucide-vue-next'
import type {Revision} from './revisionHistory'
import {parcelHistory,type ParcelTrack} from './parcelHistory'

const props=defineProps<{steps:Revision[],startRow?:number}>()
const emit=defineEmits<{jump:[face:number]}>()
const tracks=computed(()=>parcelHistory(props.steps))
const query=ref(props.startRow?.toString()??''),missing=ref(false),recurring=ref(false)
const search=computed(()=>query.value.trim())
const invalid=computed(()=>!!search.value&&(!/^[1-9]\d*$/.test(search.value)||!Number.isSafeInteger(Number(search.value))))
const matches=computed(()=>{
  if(invalid.value)return []
  const row=Number(search.value),noShape=missing.value,again=recurring.value
  if(!row&&!noShape&&!again)return tracks.value
  return tracks.value.filter(t=>(!row||row===t.row)&&(!noShape||t.face===undefined)&&(!again||t.counts.재발>0))
})
const size=5,page=ref(0)
const visible=computed(()=>matches.value.slice(page.value*size,(page.value+1)*size))
const selected=shallowRef<ParcelTrack>()
const list=ref<HTMLElement>()
onMounted(()=>{
  if(props.startRow){
    selected.value=matches.value[0]
    list.value?.querySelector('button')?.focus()
  }
})
function reset(){
  query.value=''
  missing.value=recurring.value=false
  page.value=0
  selected.value=undefined
}
watch(()=>props.steps,reset)
watch([query,missing,recurring],()=>{page.value=0;selected.value=undefined})
watch(page,()=>selected.value=undefined)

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
    <div ref="list" v-if="matches.length">
      <div v-for="(track,index) in visible" :key="index" class="entry">
        <div class="track-row">
          <button class="track-title" :aria-label="title(track)" :aria-expanded="selected===track" @click="selected=selected===track?undefined:track">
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
        <ul v-if="selected===track" :aria-label="title(track)+' 변화'">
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
    <p>오류 기록이 있는 회차만 표시합니다.</p>
  </section>
</template>

<style scoped>
.tracks{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-wrap:anywhere}
.lookup,.track-row,.options,.pages{display:flex;align-items:center;gap:8px}
.lookup{align-items:end}
.lookup label{flex:1;display:grid;gap:4px;min-width:0;font-weight:600}
button,input{margin:0;min-height:36px;font-size:13px;padding:4px 8px}
input{font-weight:400}
.options{gap:16px}
.options label{display:flex;align-items:center;gap:4px;min-height:28px;cursor:pointer}
.options input{width:17px;height:17px;min-height:0;accent-color:var(--action)}
.entry{border-bottom:1px solid var(--edge);padding:4px 0}
.track-title{flex:1;border:0;padding-inline:4px;white-space:normal;text-align:left;justify-content:start}
.track-title svg{flex:none}
.track-title[aria-expanded=true]{color:var(--action)}
.track-title[aria-expanded=true] svg{transform:rotate(180deg)}
p,small{margin:0;font-size:13px;color:var(--secondary)}
small{margin-left:8px;font-weight:400}
.again{color:var(--issue-new);font-weight:600}
ul{margin:4px 0;padding:4px 8px;background:var(--surface);list-style:none;max-height:240px;overflow:auto}
li{display:grid;grid-template-columns:36px 56px 1fr;gap:4px;padding:4px 0}
.pages{justify-content:center}
@media(pointer:coarse){button,input[type=search],.options label{min-height:44px}}
</style>
