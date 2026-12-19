<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronRight,Pause,Play} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {lotLabel,type ParcelSearch} from './parcelSearch'

const props=defineProps<{job:ParcelSearch,busy:boolean,incomplete:boolean}>()
const emit=defineEmits<{resume:[],stop:[],reset:[],settings:[],focus:[row:Feature]}>()
const remaining=computed(()=>props.job.ids.length-props.job.results.size)
const next=computed(()=>props.job.ids.find(id=>!props.job.results.has(id)))
const page=ref(0),size=20
const visible=computed(()=>props.job.ids.slice(page.value*size,(page.value+1)*size))
// 직접 페이지를 고른 뒤에는 지연 응답과 중단·재개가 도착해도 위치를 바꾸지 않는다.
let manual=false
function move(by:number){
  manual=true
  page.value+=by
}
watch([()=>props.job,()=>props.job.controller],([job],[previous])=>{
  if(job===previous&&manual)return
  manual=false
  const first=next.value??props.job.ids.find(id=>props.job.results.get(id)===null)
  page.value=first?Math.floor(props.job.ids.indexOf(first)/size):0
},{immediate:true})
function focus(id:string){
  const row=props.job.results.get(id)
  if(row)emit('focus',row)
}
</script>

<template>
  <section class="parcel-progress" aria-label="지번 조회 현황">
    <template v-if="incomplete">
      <div class="summary" role="status">
        <strong>{{job.controller?'조회 중':remaining?'조회 중단':'경계 확인 필요'}}</strong>
        <span>{{job.results.size}} / {{job.ids.length}}건 처리</span>
        <progress :max="job.ids.length" :value="job.results.size" aria-label="처리한 지번 수"/>
        <div class="counts">
          <span>확인 {{job.results.size-job.missing}}</span>
          <span>경계 없음 {{job.missing}}</span>
          <span>미완료 {{remaining}}</span>
        </div>
      </div>
      <button v-if="job.controller" class="stop" @click="emit('stop')"><Pause/>조회 중단</button>
      <template v-else>
        <p v-if="job.reason">{{job.reason}}</p>
        <p v-if="next">다음 지번 <b>{{lotLabel(next)}}</b></p>
        <button class="primary" :disabled="busy" @click="emit('resume')"><Play/>{{remaining?'남은 지번 이어서 조회':'경계 없는 지번 재조회'}}</button>
        <div class="row">
          <button v-if="/인증키|한도|도메인/.test(job.reason)" @click="emit('settings')">키 설정 열기</button>
          <button :disabled="busy" @click="emit('reset')">조회 초기화</button>
        </div>
        <p>확인한 경계만 지도에 표시합니다. 모든 지번의 경계를 찾으면 면적 계산과 저장이 가능합니다.</p>
      </template>
    </template>
    <div :key="page" class="list">
      <button v-for="id in visible" :key="id" :disabled="!job.results.get(id)" @click="focus(id)">
        <span><b>{{lotLabel(id)}}</b><small>{{id}}</small></span>
        <span v-if="job.results.get(id)" class="found">확인<ChevronRight/></span>
        <span v-else>{{!job.started?'변환':job.results.has(id)?'경계 없음':id===job.current?'조회 중':'미완료'}}</span>
      </button>
    </div>
    <div v-if="job.ids.length>size" class="row">
      <button :disabled="!page" @click="move(-1)">이전 지번</button>
      <span class="page">{{page+1}} / {{Math.ceil(job.ids.length/size)}}</span>
      <button :disabled="(page+1)*size>=job.ids.length" @click="move(1)">다음 지번</button>
    </div>
  </section>
</template>
<style scoped src="../../design/components/parcels/ParcelProgress.css"></style>
