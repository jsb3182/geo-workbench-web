<script setup lang="ts">
import {computed,ref} from 'vue'
import {ChevronLeft,ChevronRight,ScanSearch} from 'lucide-vue-next'
import type {SourceRow} from './snap'

const props=defineProps<{rows:SourceRow[],active?:number}>()
defineEmits<{zoom:[index:number]}>()
const page=ref(0),size=10
const pages=computed(()=>Math.ceil(props.rows.length/size))
const visible=computed(()=>props.rows.slice(page.value*size,(page.value+1)*size))
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const format=(n:unknown)=>Number(n)>0&&Number(n)<.001?'<0.001':area.format(Number(n))
const kinds:Record<string,string>={empty:'빈 값',all:'전체',string:'문자',number:'숫자',boolean:'논리'}
</script>

<template>
  <p v-if="rows.length>1">합계에 그룹 간 중복이 포함될 수 있습니다.</p>
  <table aria-label="그룹별 면적 비교">
    <caption>그룹별 면적 (m²)</caption>
    <thead><tr><th>합치기 전</th><th>합친 뒤</th><th>중복 차감</th></tr></thead>
    <tbody v-for="{values:v,face} in visible" :key="face">
      <tr><th colspan="3" scope="rowgroup">
        <button :aria-pressed="active===face" :aria-label="(face!+1)+'번째 그룹 확대'" @click="$emit('zoom',face!)">
          <strong :title="String(v.group_key??'')">{{v.group_key??kinds[String(v.key_type)]}}</strong>
          <span v-if="v.group_key!==null">{{kinds[String(v.key_type)]}}</span>
          <span>{{v.n_source}}건</span><ScanSearch/>
        </button>
      </th></tr>
      <tr><td>{{format(v.source_m2)}}</td><td>{{format(v.area_m2)}}</td><td>{{format(v.overlap_m2)}}</td></tr>
    </tbody>
  </table>
  <div class="pages" v-if="pages>1">
    <button aria-label="이전 그룹 목록" :disabled="!page" @click="page--"><ChevronLeft/></button>
    <span aria-live="polite">{{page+1}} / {{pages}}</span>
    <button aria-label="다음 그룹 목록" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
  </div>
</template>

<style scoped>
p{margin:0;font-size:13px;line-height:1.5;color:var(--secondary)}
th button[aria-pressed=true]{background:var(--selected);color:var(--action);box-shadow:inset 3px 0 var(--action)}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px}
caption{text-align:left;font-weight:700;padding:4px 0}
thead th{color:var(--secondary);font-weight:500;background:var(--surface)}
td,th{text-align:right;padding:8px 4px}
tbody th{border-top:1px solid var(--edge);padding:4px 0 0}
td{font:13px var(--number);overflow-wrap:anywhere}
td:nth-child(2){font-weight:700}
th button{width:100%;min-width:0;text-align:left;padding:8px 4px;gap:8px;border:0}
th strong{flex:1;white-space:pre;overflow:hidden;text-overflow:ellipsis}
th span{font-size:12px;color:var(--secondary);font-weight:400}
th svg{color:var(--action)}
.pages{display:flex;align-items:center;justify-content:space-between;font:13px var(--number)}
</style>
