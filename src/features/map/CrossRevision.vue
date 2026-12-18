<script setup lang="ts">
import {computed,ref} from 'vue'
import {Download} from 'lucide-vue-next'
import {downloadFile} from '../snap/downloadFile'
import {revisionWorkbook} from './revisionWorkbook'
import type {CrossReport} from './distanceCross'
import type {RevisionReport} from './distanceRevision'

const props=defineProps<{revision:RevisionReport,first:CrossReport,current:CrossReport,unverified:boolean}>()
const issues=computed(()=>props.current.issues.length)
const coordinates=ref(false),error=ref('')
const hasPoints=computed(()=>{
  const ids=new Set([...props.revision.rows.map(r=>r.number),...props.revision.moved])
  return [props.first,props.current].some(book=>book.rows.some(r=>ids.has(r.number)&&r.point))
})
function save(){
  error.value=''
  const include=coordinates.value&&hasPoints.value
  try{
    const data=revisionWorkbook(props.first,props.current,include)
    downloadFile(data,include?'수정-전후-비교-좌표포함.xlsx':'수정-전후-비교.xlsx')
  }catch{error.value='비교 보고서를 저장하지 못했습니다. 두 파일의 검수 결과와 위치 정보를 확인하세요.'}
}
const states=['해소','남음','신규'] as const
</script>

<template>
  <header role="status">
    <h3>수정 전후 오류 비교</h3>
    <span v-for="state in states" :key="state">{{state}} {{revision.rows.filter(row=>row.state===state).length}}곳</span>
  </header>
  <p>첫 변화표 → 수정본 · 같은 지도 번호에 오류가 계속 있으면 ‘남음’으로 표시합니다.</p>
  <ul v-if="revision.rows.length" aria-label="장소별 오류 변화" tabindex="0">
    <li v-for="row in revision.rows" :key="row.number">
      <strong :class="{fixed:row.state==='해소'}">{{row.state}}</strong>
      <b>{{row.number}}번 · {{row.name}}</b>
      <span>{{row.before}} → {{row.after}}</span>
    </li>
  </ul>
  <p v-else>원본과 연결된 장소에는 수정 전후 오류가 없습니다.</p>
  <p v-if="unverified" class="unknown">두 거리표에 좌표가 없어 실제 위치를 확인할 수 없습니다.
    <b v-if="revision.moved.length">위치가 바뀐 장소 · {{revision.moved.join('번, ')}}번</b>
  </p>
  <p v-if="revision.unmatchedBefore.length||revision.unmatchedAfter.length" class="unknown">
    지도 번호를 확인할 수 없어 비교에서 제외한 행
    <span v-if="revision.unmatchedBefore.length"> · 수정 전 {{revision.unmatchedBefore.join(', ')}}행</span>
    <span v-if="revision.unmatchedAfter.length"> · 수정 후 {{revision.unmatchedAfter.join(', ')}}행</span>
  </p>
  <details v-if="revision.previousIssues.length">
    <summary>변화표 내부 오류 · 수정 전 {{revision.previousIssues.length}}건 → 수정 후 {{issues}}건</summary>
    <p>수정 전 오류 내역</p>
    <ul aria-label="수정 전 변화표 내부 오류" tabindex="0">
      <li v-for="(issue,i) in revision.previousIssues" :key="i">{{issue}}</li>
    </ul>
  </details>
  <p v-else-if="issues" class="unknown">변화표 내부 오류 · 수정 전 0건 → 수정 후 {{issues}}건</p>
  <div class="export">
    <label><input type="checkbox" v-model="coordinates" :disabled="!hasPoints"/>보고서 좌표 포함</label>
    <button type="button" @click="save"><Download aria-hidden="true"/>비교 보고서 엑셀 저장</button>
  </div>
  <p v-if="error" role="alert" class="unknown">{{error}}</p>
  <p>네 시트에 전후 판정과 오류를 저장합니다. 좌표를 제외해도 장소명은 남습니다.</p>
</template>
<style scoped src="../../design/components/map/CrossRevision.css"></style>
