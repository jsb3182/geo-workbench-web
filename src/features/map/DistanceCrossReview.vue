<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {CircleCheck,TriangleAlert} from 'lucide-vue-next'
import type {CrossReport} from './distanceCross'

const props=defineProps<{report?:CrossReport,busy:boolean,error:string}>()
const emit=defineEmits<{check:[files:File[]],reset:[]}>()
const roles=['이전 거리표','현재 거리표','변화표']
const files=ref<(File|undefined)[]>(roles.map(()=>undefined))
const ready=computed(()=>files.value.every(Boolean))
const summary=ref<HTMLElement>()
const statuses=['누락','대상 외','불일치','일치'] as const
const counts=computed(()=>statuses.map(status=>({status,count:props.report?.rows.filter(r=>r.status===status).length||0})))
const passed=computed(()=>props.report&&!props.report.issues.length&&props.report.rows.every(r=>r.status==='일치'))
function choose(event:Event,index:number){
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  if(!file)return
  input.value=''
  emit('reset')
  files.value[index]=file
}
function inspect(){
  const [previous,current,changes]=files.value
  if(previous&&current&&changes&&!props.busy)emit('check',[previous,current,changes])
}
watch(()=>props.report,value=>{
  if(!value||!summary.value)return
  summary.value.focus({preventScroll:true})
  if(window.matchMedia('(max-width:560px)').matches)summary.value.scrollIntoView({block:'start'})
  else summary.value.scrollIntoView({block:'nearest'})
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
      <p v-if="busy" role="status">세 파일을 대조하고 있습니다.</p>
      <p v-else-if="error" role="alert">{{error}}</p>
      <p v-else>좌표가 있는 파일끼리는 위치도 대조합니다.</p>
      <button type="button" class="primary" :disabled="!ready||busy" @click="inspect">교차 검수 실행</button>
    </div>
    <template v-if="report">
      <div ref="summary" tabindex="-1" class="cross-summary" :class="{invalid:!passed}" role="status">
        <strong v-if="passed"><CircleCheck aria-hidden="true"/>교차 검수 통과</strong>
        <strong v-else><TriangleAlert aria-hidden="true"/>확인 필요</strong>
        <span v-for="item in counts" :key="item.status">{{item.status}} {{item.count}}곳</span>
        <p>출발 {{report.start}} · 전체 {{report.total}}곳 · {{report.filter}} 대상 {{report.expected}}곳 · 변화표 {{report.actual}}행</p>
      </div>
      <ul v-if="report.issues.length" tabindex="0" aria-label="변화표 내부 오류">
        <li v-for="(issue,i) in report.issues" :key="i">{{issue}}</li>
      </ul>
      <div class="scroll-table" tabindex="0" v-if="report.rows.length">
        <table aria-label="거리표 교차 검수 결과">
          <thead>
            <tr><th scope="col">지도 번호 · 목적지</th><th scope="col">원본 도로 거리</th><th scope="col">검수 결과</th></tr>
          </thead>
          <tbody>
            <tr v-for="(row,i) in report.rows" :key="i" :class="{problem:row.status!=='일치'}">
              <th scope="row">{{row.number||'—'}}번 · {{row.name||'이름 없음'}}<small>{{row.address}}</small></th>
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
      <p v-if="report.coordinateFiles<3">좌표가 없는 파일은 지도 번호·이름·주소·직선거리로 대조했습니다.</p>
    </template>
  </div>
</template>
<style scoped src="../../design/components/map/DistanceCrossReview.css"></style>
