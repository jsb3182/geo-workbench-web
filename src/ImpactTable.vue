<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,ScanSearch} from 'lucide-vue-next'
import type {SourceRow} from './snap'

const props=defineProps<{rows:SourceRow[],active?:number}>()
defineEmits<{zoom:[index:number]}>()
const page=ref(0),size=10
watch(()=>props.rows,()=>page.value=0)
const overlap=computed(()=>props.rows.reduce((sum,row)=>sum+Number(row.values.overlap_m2),0))
const pages=computed(()=>Math.ceil(props.rows.length/size))
const visible=computed(()=>props.rows.slice(page.value*size,(page.value+1)*size))
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
function format(n:unknown){
  const value=Number(n)
  return value>0&&value<.001?'<0.001':area.format(value)
}
</script>

<template>
  <table aria-label="필지별 교차 면적">
    <caption>교차 면적 {{format(overlap)}} m²</caption>
    <thead><tr><th>원본 행</th><th>필지 ㎡</th><th>교차 ㎡</th><th>비율</th></tr></thead>
    <tbody>
      <tr v-for="{face,values:v} in visible" :key="face" :class="{active:active===face}">
        <th scope="row">
          <button :aria-pressed="active===face" :aria-label="v.row_b+'행 필지 확대'" @click="$emit('zoom',face!)">
            {{v.row_b}}<ScanSearch/>
          </button>
        </th>
        <td>{{format(v.area_m2)}}</td>
        <td>{{format(v.overlap_m2)}}</td>
        <td>{{v.coverage==='partial'&&Number(v.ratio_pct)>99.999?'>99.999':format(v.ratio_pct)}}%</td>
      </tr>
    </tbody>
  </table>
  <div class="pages" v-if="pages>1">
    <button aria-label="이전 필지 목록" :disabled="!page" @click="page--"><ChevronLeft/></button>
    <span aria-live="polite">{{page+1}} / {{pages}}</span>
    <button aria-label="다음 필지 목록" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
  </div>
</template>

<style scoped>
table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px}
caption{text-align:left;color:var(--secondary);font-weight:600;padding-bottom:8px}
th,td{padding:4px 2px;text-align:right;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
thead{color:var(--secondary);background:var(--surface)}
th:first-child{text-align:left}
td,.pages{font:13px var(--number)}
th button{width:100%;font:inherit;padding:4px 0;border:0;color:var(--action);gap:4px;background:transparent}
th svg{width:14px;flex-shrink:0}
tr.active{background:var(--selected)}
.pages{display:flex;align-items:center;justify-content:space-between}
</style>
