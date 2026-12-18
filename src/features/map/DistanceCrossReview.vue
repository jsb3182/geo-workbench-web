<script setup lang="ts">
import {computed,nextTick,ref,shallowRef,watch} from 'vue'
import {CircleCheck,Download,MapPin,TriangleAlert} from 'lucide-vue-next'
import {downloadFile} from '../snap/downloadFile'
import type {createRoadClient} from '../roads/roadClient'
import CrossErrorMap from './CrossErrorMap.vue'
import {crossErrorWorkbook} from './crossErrorWorkbook'
import type {CrossReport} from './distanceCross'
import {compareRevisions} from './distanceRevision'
import CrossRevision from './CrossRevision.vue'

const props=defineProps<{roads:ReturnType<typeof createRoadClient>,result?:CrossReport,busy:boolean,error:string}>()
const emit=defineEmits<{check:[files:File[]],reset:[],mapped:[value:boolean]}>()
const roles=['이전 거리표','현재 거리표','변화표']
const files=ref<(File|undefined)[]>(roles.map(()=>undefined))
const ready=computed(()=>files.value.every(Boolean))
const summary=ref<HTMLElement>(),comparison=ref<HTMLElement>()
const first=shallowRef<CrossReport>()
const revisedName=ref('')
const review=computed(()=>{
  const report=props.result
  if(!first.value||!report)return {report}
  try{return {report,revision:compareRevisions(first.value,report)}}
  catch(error){return {error:error instanceof Error?error.message:'수정본을 비교하지 못했습니다.'}}
})
const report=computed(()=>review.value.report)
const unverified=computed(()=>!report.value?.origin&&report.value?.coordinateFiles===1)
const statuses=['누락','대상 외','불일치','일치'] as const
const counts=computed(()=>statuses.map(status=>({status,count:report.value?.rows.filter(r=>r.status===status).length||0})))
const passed=computed(()=>report.value&&!report.value.issues.length&&report.value.rows.every(r=>r.status==='일치'))
const preview=ref<InstanceType<typeof CrossErrorMap>>()
const mapped=ref(false),selected=ref(0),coordinates=ref(false),saveError=ref('')
const points=computed(()=>report.value?.rows.filter(r=>r.status!=='일치'&&r.point).length||0)
const mapButton=ref<HTMLButtonElement>()
const scroller=ref<HTMLElement>()
watch(mapped,value=>emit('mapped',value))
function highlight(number:number){
  selected.value=number
  nextTick(()=>{
    const list=scroller.value
    const tr=list?.querySelector('tr.chosen')
    if(list&&tr&&list.scrollHeight>list.clientHeight){
      const offset=tr.getBoundingClientRect().top-list.getBoundingClientRect().top
      list.scrollTop+=offset-(list.clientHeight-tr.clientHeight)/2
    }
  })
}
async function locate(number=0){
  if(!points.value)return
  mapped.value=true
  await nextTick()
  preview.value?.locate(number)
}
function closeMap(){
  mapped.value=false
  selected.value=0
  mapButton.value?.focus()
}
function save(){
  if(!report.value||passed.value)return
  saveError.value=''
  try{
    const data=crossErrorWorkbook(report.value,coordinates.value)
    downloadFile(data,coordinates.value?'교차-검수-오류-좌표포함.xlsx':'교차-검수-오류.xlsx')
  }catch{saveError.value='오류 엑셀을 저장하지 못했습니다. 파일과 위치 정보를 다시 확인하세요.'}
}
function clearRevision(){
  first.value=undefined
  revisedName.value=''
}
function choose(event:Event,index?:number){
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  if(!file)return
  input.value=''
  if(index===undefined){
    if(props.busy)return
    // 같은 이름으로 여러 번 저장해도 처음 성공한 교차 검수를 기준으로 유지한다.
    first.value??=props.result
    if(!first.value)return
    revisedName.value=file.name
    inspect(file)
    return
  }
  clearRevision()
  emit('reset')
  files.value[index]=file
}
function inspect(revised?:File){
  const [previous,current,changes]=files.value
  if(!previous||!current||!changes||props.busy)return
  if(!revised)clearRevision()
  emit('check',[previous,current,revised??changes])
}
watch(report,value=>{
  mapped.value=coordinates.value=false
  selected.value=0
  saveError.value=''
  const target=comparison.value??summary.value
  if(!value||!target)return
  target.focus({preventScroll:true})
  target.scrollIntoView({block:comparison.value||window.matchMedia('(max-width:560px)').matches?'start':'nearest'})
},{flush:'post'})
</script>

<template>
  <div class="cross">
    <div class="sources">
      <p>같은 출발지와 목적지로 저장한 전체 거리표 두 개와 변화표를 선택하세요. 파일명이 같아도 이전과 현재를 구분해 넣으세요.</p>
      <div v-for="(role,i) in roles" :key="role" class="slot">
        <strong>{{role}}</strong>
        <span :title="files[i]?.name" :id="'cross-name-'+i">{{files[i]?.name||'선택 안 함'}}</span>
        <label>
          {{files[i]?'바꾸기':'선택'}}
          <input type="file" accept=".xlsx" :aria-label="role" :aria-describedby="'cross-name-'+i" @change="choose($event,i)"/>
        </label>
      </div>
    </div>
    <div class="run">
      <p v-if="busy" role="status">{{first?'수정한 변화표를 비교하고 있습니다.':'세 파일을 대조하고 있습니다.'}}</p>
      <p v-else-if="error||review.error" role="alert">{{error||review.error}}</p>
      <p v-else-if="first">교차 검수를 다시 실행하면 첫 변화표의 결과로 돌아갑니다.</p>
      <p v-else>좌표가 있는 파일끼리는 위치도 대조합니다.</p>
      <button type="button" class="primary" :disabled="!ready||busy" @click="inspect()">교차 검수 실행</button>
    </div>
    <div v-if="report||first" class="slot revise">
      <div>
        <strong>{{first?'수정본':'수정 전후 비교'}}</strong>
        <span v-if="revisedName" :title="revisedName">{{revisedName}}</span>
        <p id="revision-help">첫 변화표와 필터·좌표 설정이 같은 파일을 선택하면 자동으로 비교합니다.</p>
      </div>
      <label>
        수정한 변화표 불러오기
        <input type="file" accept=".xlsx" aria-label="수정한 변화표" aria-describedby="revision-help" :disabled="busy" @change="choose($event)"/>
      </label>
    </div>
    <template v-if="report">
      <section v-if="first&&review.revision" ref="comparison" tabindex="-1" aria-label="수정 전후 오류 비교">
        <CrossRevision :revision="review.revision" :first="first" :current="report" :unverified="unverified"/>
      </section>
      <div ref="summary" tabindex="-1" class="cross-summary" :class="{invalid:!passed}" role="status">
        <b v-if="first">수정본</b>
        <strong v-if="passed"><CircleCheck aria-hidden="true"/>{{first&&unverified?'교차 검수 통과 · 위치 미검증':'교차 검수 통과'}}</strong>
        <strong v-else><TriangleAlert aria-hidden="true"/>확인 필요</strong>
        <span v-for="item in counts" :key="item.status">{{item.status}} {{item.count}}곳</span>
        <p>출발 {{report.start}} · 전체 {{report.total}}곳 · {{report.filter}} 대상 {{report.expected}}곳 · 변화표 {{report.actual}}행</p>
      </div>
      <ul v-if="report.issues.length" tabindex="0" aria-label="변화표 내부 오류">
        <li v-for="(issue,i) in report.issues" :key="i">{{issue}}</li>
      </ul>
      <div class="error-tools" v-if="!passed">
        <button type="button" ref="mapButton" :disabled="!points" :aria-expanded="mapped" @click="mapped?closeMap():locate()">
          <MapPin aria-hidden="true"/>{{mapped?'지도 접기':'오류 지도'}}
        </button>
        <label><input type="checkbox" v-model="coordinates" :disabled="!points"/>좌표 포함</label>
        <button type="button" @click="save"><Download aria-hidden="true"/>오류 엑셀 저장</button>
      </div>
      <p v-if="saveError" role="alert">{{saveError}}</p>
      <div class="error-view" :class="{split:mapped}">
        <CrossErrorMap v-if="mapped" :report="report" :roads="roads" ref="preview" @select="highlight" @close="closeMap"/>
        <div ref="scroller" class="scroll-table" tabindex="0" v-if="report.rows.length">
          <table aria-label="거리표 교차 검수 결과">
            <thead>
              <tr><th scope="col">지도 번호 · 목적지</th><th scope="col">원본 도로 거리</th><th scope="col">검수 결과</th></tr>
            </thead>
            <tbody>
              <tr v-for="(row,i) in report.rows" :key="i" :class="{problem:row.status!=='일치',chosen:selected>0&&selected===row.number}">
                <th scope="row">
                  <button v-if="row.status!=='일치'&&row.point" class="find" type="button" :aria-pressed="selected===row.number"
                    :aria-label="row.number+'번 '+row.name+' 지도에서 찾기'" @click="locate(row.number)">
                    <MapPin aria-hidden="true"/>{{row.number}}번 · {{row.name}}
                  </button>
                  <template v-else>{{row.number||'—'}}번 · {{row.name||'이름 없음'}}</template>
                  <small>{{row.address}}</small>
                  <small v-if="row.status!=='일치'&&!row.point">좌표 없음</small>
                </th>
                <td>이전 {{row.before}}<br/>현재 {{row.after}}<small>{{row.kind}}{{row.delta===undefined?'':' · '+(row.delta>0?'+':'')+row.delta+' m'}}</small></td>
                <td>
                  <strong>{{row.status}}</strong>
                  <small v-if="row.lines.length">변화표 {{row.lines.join(', ')}}행</small>
                  <small v-for="reason in row.reasons" :key="reason">{{reason}}</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p v-if="!passed">오류 엑셀에는 장소명과 주소가 포함됩니다. 좌표가 없는 오류도 목록에 남습니다.</p>
      <p v-else-if="report.coordinateFiles<3">좌표가 없는 파일은 지도 번호·이름·주소·직선거리로 대조했습니다.</p>
    </template>
  </div>
</template>
<style scoped src="../../design/components/map/DistanceCrossReview.css"></style>
