<script setup lang="ts">
import type {RevisionReport} from './distanceRevision'

defineProps<{revision:RevisionReport,issues:number,unverified:boolean}>()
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
</template>
<style scoped src="../../design/components/map/CrossRevision.css"></style>
