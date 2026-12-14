<script setup lang="ts">
import {computed,ref,useId,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,LocateFixed} from 'lucide-vue-next'
import type {GroupIssue} from './groupCheck'

const props=defineProps<{issues:GroupIssue[],saving:boolean}>()
const emit=defineEmits<{jump:[face:number],save:[]}>()
const kind=ref(''),excel=ref(''),page=ref(0)
const list=ref<HTMLUListElement>()
const prefix=useId()
const size=10
const kinds=computed(()=>{
  const counts=new Map<string,number>()
  for(const issue of props.issues)counts.set(issue.kind,(counts.get(issue.kind)??0)+1)
  return counts
})
const matches=computed(()=>{
  const n=excel.value.trim()
  if(!kind.value&&!n)return props.issues
  return props.issues.filter(i=>(!kind.value||i.kind===kind.value)&&(!n||String(i.excelRow??'')===n))
})
watch([kind,excel],()=>page.value=0)
watch([kind,excel,page],()=>list.value?.scrollTo(0,0))
const start=computed(()=>page.value*size)
const visible=computed(()=>matches.value.slice(start.value,start.value+size))
</script>

<template>
  <section class="review" aria-label="대조 오류 검토">
    <div class="filters">
      <label>오류 유형
        <select v-model="kind">
          <option value="">전체 ({{issues.length.toLocaleString()}})</option>
          <option v-for="[name,count] in kinds" :key="name" :value="name">{{name}} ({{count.toLocaleString()}})</option>
        </select>
      </label>
      <label>엑셀 행 번호<input type="search" inputmode="numeric" maxlength="5" placeholder="예) 3" v-model="excel"></label>
    </div>
    <div class="results">
      <span role="status">{{matches.length?'검색 결과 '+matches.length.toLocaleString()+'건':'조건에 맞는 오류가 없습니다.'}}</span>
      <button :disabled="!kind&&!excel" @click="kind='';excel=''">조건 초기화</button>
    </div>
    <ul v-if="matches.length" ref="list" aria-label="오류 목록">
      <li v-for="(issue,i) in visible" :key="start+i">
        <div :id="prefix+'-'+(start+i)">
          <strong>{{issue.kind}}</strong>
          <span v-if="issue.group" class="group">{{issue.group}}번 그룹</span>
          <small>{{issue.excelRow?issue.sheet+' '+issue.excelRow+'행':issue.sheet==='선택 필지'?'엑셀 행 없음':issue.sheet}}<template v-if="issue.row"> · 원본 {{issue.row}}행</template></small>
        </div>
        <button v-if="issue.face!==undefined" :aria-label="'원본 '+issue.row+'행 지도 이동'"
          :aria-describedby="prefix+'-'+(start+i)" @click="emit('jump',issue.face)">
          <LocateFixed/>지도 이동
        </button>
      </li>
    </ul>
    <div v-if="matches.length>size" class="pages">
      <button aria-label="이전 오류" :disabled="page===0" @click="page--"><ChevronLeft/></button>
      <span aria-live="polite">{{page+1}} / {{Math.ceil(matches.length/size)}}</span>
      <button aria-label="다음 오류" :disabled="start+size>=matches.length" @click="page++"><ChevronRight/></button>
    </div>
    <button :disabled="saving" @click="emit('save')"><Download/>{{saving?'검토표 만드는 중':'전체 오류 엑셀 저장'}}</button>
    <small>검색 조건과 관계없이 오류 {{issues.length.toLocaleString()}}건을 저장합니다. 좌표와 원본 속성값은 제외합니다.</small>
  </section>
</template>

<style scoped>
.review{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:13px}
.filters{display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:8px}
label{display:grid;gap:4px;min-width:0;font-weight:600}
select,input{margin:0;padding:4px 8px;min-width:0;width:100%;height:36px;font-size:13px;font-weight:400}
.group{margin-left:8px;color:var(--secondary)}
ul{max-height:clamp(180px,35vh,390px);overflow:auto;list-style:none;margin:0;padding:0;border-top:1px solid var(--edge)}
li,.results,.pages{display:flex;align-items:center;gap:8px;justify-content:space-between}
li{padding:8px 0;border-bottom:1px solid var(--edge);line-height:1.5;overflow-wrap:anywhere}
small{display:block;color:var(--secondary);font-size:13px;line-height:1.5}
li button:focus-visible{outline-offset:-3px}
@media(pointer:coarse){.review button,.review input,.review select{min-height:44px}}
li button,.results button,.pages button{flex:none;font-size:13px;gap:4px;padding:4px 8px;min-height:34px}
.pages{justify-content:center;font-family:var(--number)}
</style>
