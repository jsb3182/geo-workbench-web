<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronRight,Pause,Play} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {lotLabel,requestIds,type ParcelSearch} from './parcelSearch'
import {reviewCorrections} from './parcelCorrection'

const props=defineProps<{job:ParcelSearch,busy:boolean,incomplete:boolean}>()
const emit=defineEmits<{resume:[],stop:[],reset:[],settings:[],focus:[row:Feature],correct:[],retry:[]}>()
const remaining=computed(()=>props.job.ids.length-props.job.results.size)
const next=computed(()=>props.job.ids.find(id=>!props.job.results.has(id)))
const page=ref(0),size=20
const filter=ref<'전체'|'경계 없음'|'미완료'|'수정 중'>('전체')
const editing=computed(()=>props.incomplete&&!props.job.controller)
const locked=computed(()=>props.busy||!!props.job.drafts.size)
const separateRetry=computed(()=>{
  const count=requestIds(props.job,true).length
  return count>0&&count<remaining.value
})
const review=computed(()=>reviewCorrections(props.job))
const filtered=computed(()=>{
  const {ids,results,drafts}=props.job
  switch(filter.value){
    case '경계 없음':return ids.filter(id=>results.get(id)===null)
    case '미완료':return ids.filter(id=>!results.has(id))
    case '수정 중':return ids.filter(id=>drafts.has(id))
    default:return ids
  }
})
const visible=computed(()=>filtered.value.slice(page.value*size,(page.value+1)*size))
function choose(name:typeof filter.value){
  filter.value=name
  manual=false
  page.value=0
}
// 한 줄 입력창이 줄바꿈을 지우면 서로 다른 지번이 하나로 붙는다.
function paste(event:ClipboardEvent){
  const text=event.clipboardData?.getData('text/plain')
  if(text&&(/[\r\n]/.test(text)||text.length>24)){
    event.preventDefault()
    const input=event.target as HTMLInputElement
    input.setCustomValidity('한 칸에는 지번 하나만 붙여 넣으세요.')
    input.reportValidity()
    input.setCustomValidity('')
  }
}
function edit(id:string,event:Event){
  const value=(event.target as HTMLInputElement).value
  if(value.trim())props.job.drafts.set(id,value)
  else props.job.drafts.delete(id)
}
watch(()=>props.job.drafts.size,count=>{
  if(filter.value!=='수정 중')return
  if(!count)choose('전체')
  else page.value=Math.min(page.value,Math.ceil(count/size)-1)
})
// 직접 페이지를 고른 뒤에는 지연 응답과 중단·재개가 도착해도 위치를 바꾸지 않는다.
let manual=false
function move(by:number){
  manual=true
  page.value+=by
}
watch([()=>props.job,()=>props.job.controller],([job],[previous])=>{
  if(job===previous&&manual&&filter.value==='전체')return
  choose('전체')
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
        <strong>{{job.controller?'조회 중':job.reason&&remaining?'조회 중단':'경계 확인 필요'}}</strong>
        <span>{{job.results.size}} / {{job.ids.length}}건 처리</span>
        <progress :max="job.ids.length" :value="job.results.size" aria-label="처리한 지번 수"/>
        <div class="counts">
          <span>확인 {{job.results.size-job.missing}}</span>
          <template v-if="job.controller">
            <span>경계 없음 {{job.missing}}</span>
            <span>미완료 {{remaining}}</span>
          </template>
          <span v-else>총 {{job.ids.length}}건 중 {{remaining+job.missing}}건 확인 필요</span>
        </div>
      </div>
      <button v-if="job.controller" class="stop" @click="emit('stop')"><Pause/>조회 중단</button>
      <template v-else>
        <p v-if="job.reason">{{job.reason}}</p>
        <p v-if="next">다음 지번 <b>{{lotLabel(next)}}</b></p>
        <button v-if="separateRetry" class="primary" :disabled="locked" @click="emit('retry')">
          <Play/>수정분 이어서 조회
        </button>
        <button :class="separateRetry?'stop':'primary'" :disabled="locked" @click="emit('resume')">
          <Play/><span v-if="remaining">남은 지번 이어서 조회</span><span v-else>경계 없는 지번 재조회</span>
        </button>
        <div class="row">
          <button v-if="/인증키|한도|도메인/.test(job.reason)" @click="emit('settings')">키 설정 열기</button>
          <button :disabled="busy" @click="emit('reset')">조회 초기화</button>
        </div>
        <p>모든 경계를 확인한 뒤 면적 계산과 저장이 가능합니다.</p>
        <div class="filters" role="group" aria-label="조회 상태로 선별">
          <button :aria-pressed="filter==='전체'" @click="choose('전체')">전체</button>
          <button :aria-pressed="filter==='경계 없음'" :disabled="!job.missing" @click="choose('경계 없음')">경계 없음 {{job.missing}}</button>
          <button :aria-pressed="filter==='미완료'" :disabled="!remaining" @click="choose('미완료')">미완료 {{remaining}}</button>
        </div>
        <p>같은 법정동에서 바꿀 지번만 입력하세요. 빈칸과 같은 번호는 그대로 둡니다.</p>
        <div v-if="job.drafts.size" class="row">
          <button :aria-pressed="filter==='수정 중'" @click="choose('수정 중')">수정 중 {{job.drafts.size}}</button>
          <button :disabled="busy" @click="job.drafts.clear()">수정 취소</button>
        </div>
      </template>
    </template>
    <div :key="filter+page" class="list" :class="{correcting:editing}">
      <div v-for="id in visible" :key="id">
        <button :disabled="!job.results.get(id)" @click="focus(id)">
          <span><b>{{lotLabel(id)}}</b><small>{{id}}</small></span>
          <span v-if="job.results.get(id)" class="found">확인<ChevronRight/></span>
          <span v-else>{{!job.started?'변환':job.results.has(id)?'경계 없음':id===job.current?'조회 중':'미완료'}}</span>
        </button>
        <div v-if="editing&&!job.results.get(id)" class="edit">
          <label>새 지번<input :value="job.drafts.get(id)" :aria-label="lotLabel(id)+' 새 지번'"
            placeholder="예) 12-3, 산7" autocomplete="off" maxlength="24" :disabled="busy" @paste="paste" @input="edit(id,$event)"></label>
          <div v-if="review.changes.has(id)" class="comparison">
            <b>{{lotLabel(id)}} → {{lotLabel(review.changes.get(id)!)}}</b>
            <small>{{review.changes.get(id)}}</small>
          </div>
        </div>
      </div>
    </div>
    <div v-if="filtered.length>size" class="row">
      <button :disabled="!page" @click="move(-1)">이전 지번</button>
      <span class="page">{{page+1}} / {{Math.ceil(filtered.length/size)}}</span>
      <button :disabled="(page+1)*size>=filtered.length" @click="move(1)">다음 지번</button>
    </div>
    <div v-if="editing&&job.drafts.size" class="submit">
      <p v-if="review.error" role="alert">{{review.error}}</p>
      <p v-else role="status">{{review.changes.size?'전체 페이지에서 바뀐 '+review.changes.size+'건만 조회합니다.':'기존 지번과 같습니다.'}}</p>
      <button class="primary" :disabled="busy||!!review.error||!review.changes.size" @click="emit('correct')">수정한 지번만 조회</button>
    </div>
  </section>
</template>
<style scoped src="../../design/components/parcels/ParcelProgress.css"></style>
