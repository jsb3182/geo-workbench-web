<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,ScanSearch,Table2,X} from 'lucide-vue-next'
import {selectionRange,type BandSelection} from './bandSelection'

const props=defineProps<{selection:BandSelection,busy:boolean}>()
defineEmits<{clear:[],fit:[],open:[row:number],save:[format:'xlsx'|'gpkg']}>()
const page=ref(0),size=10
watch(()=>props.selection,()=>page.value=0)
const pages=computed(()=>Math.ceil(props.selection.count/size))
const visible=computed(()=>props.selection.rows.slice(page.value*size,(page.value+1)*size))
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const format=(n:number)=>n>0&&n<.001?'<0.001':area.format(n)
</script>

<template>
  <section aria-label="선택 필지 목록">
    <div class="tools">
      <strong><bdi>{{selection.value}}</bdi> · {{selection.kind}}</strong>
      <button title="선택 필지 확대" aria-label="선택 필지 확대" @click="$emit('fit')"><ScanSearch/></button>
      <button title="필지 강조 해제" aria-label="필지 강조 해제" @click="$emit('clear')"><X/></button>
    </div>
    <div class="summary" role="status">
      {{selectionRange(selection)}}<br>고유 필지 {{selection.count.toLocaleString()}}건 · {{format(selection.overlap)}} m²
    </div>
    <table aria-label="선택 필지별 교차 면적">
      <thead><tr><th>원본 행</th><th>교차 ㎡</th><th>비율</th></tr></thead>
      <tbody>
        <tr v-for="r in visible" :key="r.row">
          <th scope="row">
            <button :aria-label="r.row+'행 원본 열기'" @click="$emit('open',r.row)">{{r.row}}<Table2/></button>
          </th>
          <td>{{format(r.overlap)}}</td>
          <td>{{format(Math.min(100,r.overlap*100/r.area))}}%</td>
        </tr>
      </tbody>
    </table>
    <div v-if="pages>1" class="pages">
      <button aria-label="이전 선택 필지" :disabled="!page" @click="page--"><ChevronLeft/></button>
      <span aria-live="polite">{{page+1}} / {{pages}}</span>
      <button aria-label="다음 선택 필지" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
    </div>
    <p>행 번호를 누르면 B 속성표에서 원본을 엽니다. 선택 파일은 이 그룹의 모든 페이지를 포함합니다.</p>
    <button :disabled="busy" @click="$emit('save','xlsx')"><Download/>선택 필지 엑셀</button>
    <button :disabled="busy" @click="$emit('save','gpkg')"><Download/>선택 필지 GeoPackage</button>
  </section>
</template>

<style scoped>
section{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;border-block:1px solid var(--edge);padding-block:12px}
.tools,.pages{display:flex;align-items:center;gap:4px}
.tools strong{flex:1;overflow-wrap:anywhere;font-size:14px}
.tools button{padding:8px}
.summary{font-size:14px;line-height:1.6;font-weight:600}
.pages{justify-content:space-between;font:13px var(--number)}
p{color:var(--secondary);font-size:13px;line-height:1.5;margin:0}
table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px}
th,td{padding:4px;text-align:right;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
th:first-child{text-align:left}
thead{color:var(--secondary);background:var(--surface)}
td{font-family:var(--number)}
th button{width:100%;justify-content:flex-start;border:0;background:transparent;color:var(--action);font:inherit;padding:4px 0;gap:4px}
th svg{width:14px;flex-shrink:0}
</style>
