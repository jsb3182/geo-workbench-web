<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight} from 'lucide-vue-next'
import {bandLabel,type BandStats} from './distanceBands'
import type {BandGrouping} from './bandGroups'

const props=defineProps<{stats:BandStats,report:BandGrouping}>()
const page=ref(0),scope=ref(-1),size=10
const total=computed(()=>scope.value<0?{count:props.stats.rows.length,overlap:props.stats.overlap}:props.stats.bands[scope.value])
const pages=computed(()=>Math.ceil(props.report.groups.length/size))
const visible=computed(()=>props.report.groups.slice(page.value*size,(page.value+1)*size)
  .map(g=>({value:g.value,kind:g.kind,metric:scope.value<0?g:g.bands[scope.value]})))
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const format=(n:number)=>n>0&&n<.001?'<0.001':area.format(n)
watch(()=>props.report,()=>{scope.value=-1;page.value=0})
watch(scope,()=>page.value=0)
</script>

<template>
  <label>비교 범위
    <select v-model.number="scope" aria-label="속성 통계의 거리 구간">
      <option :value="-1">전체 구간</option>
      <option v-for="(band,i) in stats.bands" :key="band.to" :value="i">{{bandLabel(band)}}</option>
    </select>
  </label>
  <table aria-label="필지 속성별 통계">
    <caption>{{report.field||'(이름 없는 열)'}} · {{report.groups.length.toLocaleString()}}개 그룹</caption>
    <thead><tr><th>속성값</th><th>필지 수</th><th>교차 면적(㎡)</th></tr></thead>
    <tbody>
      <tr v-for="({value,kind,metric},i) in visible" :key="i">
        <th scope="row"><bdi>{{value}}</bdi><small>{{kind}}</small></th>
        <td>{{metric.count.toLocaleString()}}</td>
        <td>{{format(metric.overlap)}}</td>
      </tr>
    </tbody>
    <tfoot><tr><th scope="row">전체 합계</th><td>{{total.count.toLocaleString()}}</td><td>{{format(total.overlap)}}</td></tr></tfoot>
  </table>
  <div v-if="pages>1" class="pages">
    <button aria-label="이전 속성 그룹" :disabled="!page" @click="page--"><ChevronLeft/></button>
    <span aria-live="polite">{{page+1}} / {{pages}}</span>
    <button aria-label="다음 속성 그룹" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
  </div>
  <p>엑셀에는 선택한 열의 모든 그룹과 전체 거리 구간이 함께 저장됩니다.</p>
</template>

<style scoped>
label,.pages{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:14px}
select{margin:0;width:0;flex:1;font-size:14px}
table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px}
caption{text-align:left;color:var(--secondary);padding-bottom:8px;overflow-wrap:anywhere}
th,td{padding:8px 4px;text-align:right;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
th:first-child{width:39%;text-align:left}
th:nth-child(2){width:21%}
thead,tfoot{background:var(--surface)}
tfoot{font-weight:600}
td{font-family:var(--number)}
small{display:block;color:var(--secondary);font-size:12px;font-weight:400}
bdi{white-space:pre-wrap}
p{color:var(--secondary);font-size:13px;line-height:1.5;margin:0}
</style>
