<script setup lang="ts">
import {computed,inject,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,FileSpreadsheet,LocateFixed,ScanSearch,X} from 'lucide-vue-next'
import {changeEntries,trackTitle,type ParcelTrack} from './parcelHistory'
import {changeSlice,historyMapKey,historyTargets} from './historyMap'
import HistoryFileCheck from './HistoryFileCheck.vue'
import type {HistoryState} from './historySummary'

const props=defineProps<{tracks:ParcelTrack[],picked:ReadonlySet<ParcelTrack>,round:number,state:HistoryState}>()
const emit=defineEmits<{jump:[face:number],close:[]}>()
const label=computed(()=>props.round+'차 '+props.state)
const rows=computed(()=>changeEntries(props.tracks,props.picked,props.round,props.state))
const page=ref(0),size=5
const visible=computed(()=>rows.value.slice(page.value*size,(page.value+1)*size))
const list=ref<HTMLElement>()
const map=inject(historyMapKey)!
const targets=computed(()=>historyTargets(rows.value,map.resolve))
const showAll=ref<HTMLButtonElement>()
function save(mapped:boolean){
  if(!map.busy())map.save(changeSlice(rows.value,props.round,props.state,map.resolve,mapped),mapped)
}
function clear(){
  if(map.active())map.highlight([])
}
watch(rows,()=>{
  page.value=0
  clear()
})
onBeforeUnmount(clear)
onMounted(()=>{
  list.value?.focus({preventScroll:true})
  list.value?.scrollIntoView({block:'nearest'})
})
</script>

<template>
  <section ref="list" class="changes" tabindex="-1" :aria-label="label+' 해당 필지'" @keydown.esc.stop.prevent="emit('close')">
    <div class="head">
      <strong>{{label}} · {{rows.length.toLocaleString('ko-KR')}}개 항목</strong>
      <button type="button" aria-label="목록 닫기" @click="emit('close')"><X aria-hidden="true"/></button>
    </div>
    <div class="extent">
      <p role="status">
        <strong>지도 표시 {{targets.faces.length.toLocaleString('ko-KR')}}필지</strong>
        <span v-if="targets.missing">도형 없음 {{targets.missing.toLocaleString('ko-KR')}}개 ({{targets.missingCount.toLocaleString('ko-KR')}}건)</span>
      </p>
      <div class="actions">
        <button ref="showAll" type="button" :disabled="!targets.faces.length" @click="map.highlight(targets.faces)">
          <ScanSearch aria-hidden="true"/>전체 지도 보기
        </button>
        <button v-if="map.active()" type="button" @click="clear();showAll?.focus()">강조 해제</button>
      </div>
      <p v-if="map.active()">모든 페이지의 해당 필지를 강조했습니다. 숨긴 도형은 강조하는 동안만 표시됩니다.</p>
    </div>
    <ul>
      <li v-for="{track,count} in visible" :key="track.row??trackTitle(track)">
        <span>{{trackTitle(track)}}</span>
        <b>{{count.toLocaleString('ko-KR')}}건</b>
        <button v-if="track.face!==undefined&&map.resolve(track)!==undefined" type="button" :aria-label="label+' '+trackTitle(track)+' 지도 이동'"
          @click="emit('jump',track.face)"><LocateFixed aria-hidden="true"/>지도</button>
        <small v-else>도형 없음</small>
      </li>
    </ul>
    <div v-if="rows.length>size" class="pager">
      <button type="button" aria-label="이전 변화 항목" :disabled="!page" @click="page--"><ChevronLeft aria-hidden="true"/></button>
      <span aria-live="polite">{{page+1}} / {{Math.ceil(rows.length/size)}}</span>
      <button type="button" aria-label="다음 변화 항목" :disabled="(page+1)*size>=rows.length" @click="page++"><ChevronRight aria-hidden="true"/></button>
    </div>
    <div class="exports" role="group" :aria-label="label+' 전체 페이지 저장'" :aria-busy="map.busy()">
      <span>{{map.busy()?'파일을 준비하고 있습니다.':'모든 페이지 · '+label}}</span>
      <button type="button" :disabled="map.busy()||!targets.faces.length" @click="save(true)">
        <Download aria-hidden="true"/>필지 GeoPackage 저장
      </button>
      <button type="button" :disabled="map.busy()||!targets.missing" @click="save(false)">
        <FileSpreadsheet aria-hidden="true"/>도형 없음 엑셀 저장
      </button>
    </div>
    <HistoryFileCheck :rows="rows" :round="round" :state="state" :mapped="targets.faces.length>0" :missing="targets.missing>0" @jump="emit('jump',$event)"/>
  </section>
</template>

<style scoped src="../../design/components/review/ChangeParcels.css"></style>
