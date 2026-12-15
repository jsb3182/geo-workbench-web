<script setup lang="ts">
import {computed,ref,useId,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,LocateFixed} from 'lucide-vue-next'
import type {GroupIssue} from './groupCheck'
import type {Change,ChangeState} from './groupChanges'
import type {GroupResult} from './groupCheck.worker'

const props=defineProps<{result:GroupResult,saving:boolean}>()
const emit=defineEmits<{jump:[face:number],save:[]}>()
const kind=ref(''),excel=ref(''),page=ref(0),state=ref<ChangeState>()
const comparison=computed(()=>'changes' in props.result?props.result:undefined)
type Item=GroupIssue&Partial<Pick<Change,'state'|'beforeRow'>>
const all=computed<Item[]>(()=>'changes' in props.result?props.result.changes:props.result.issues)
const issues=computed(()=>state.value?all.value.filter(i=>i.state===state.value):all.value)
function selectState(value?:ChangeState){
  state.value=state.value===value?undefined:value
  excel.value=''
  kind.value=''
}
function location(i:Item){
  if(!i.state)return i.excelRow?i.sheet+' '+i.excelRow+'행':i.sheet==='선택 필지'?'엑셀 행 없음':i.sheet
  return [i.sheet,i.beforeRow&&'수정 전 '+i.beforeRow+'행',i.excelRow&&'수정 후 '+i.excelRow+'행'].filter(Boolean).join(' / ')
}
const list=ref<HTMLUListElement>()
const prefix=useId()
const size=10
const kinds=computed(()=>{
  const counts=new Map<string,number>()
  for(const issue of issues.value)counts.set(issue.kind,(counts.get(issue.kind)??0)+1)
  return counts
})
const matches=computed(()=>{
  const n=excel.value.trim()
  if(!kind.value&&!n)return issues.value
  return issues.value.filter(i=>(!kind.value||i.kind===kind.value)&&(!n||String(i.excelRow)===n||String(i.beforeRow)===n))
})
watch(()=>props.result,()=>{selectState();page.value=0})
watch([state,kind,excel],()=>page.value=0)
watch([()=>props.result,state,kind,excel,page],()=>list.value?.scrollTo(0,0))
const start=computed(()=>page.value*size)
const visible=computed(()=>matches.value.slice(start.value,start.value+size))
</script>

<template>
  <section class="review" aria-label="대조 오류 검토">
    <template v-if="comparison">
      <strong role="status">수정 전 {{comparison.before.toLocaleString()}}건 → 수정 후 {{comparison.after.toLocaleString()}}건</strong>
      <div class="states" role="group" aria-label="전후 오류 상태">
        <template v-for="(count,name) in comparison.counts" :key="name">
          <button v-if="count||!name.endsWith('확인')" :disabled="!count" :aria-pressed="state===name"
            @click="selectState(name)">{{name}} {{count.toLocaleString()}}건</button>
        </template>
      </div>
      <small v-if="comparison.counts['수정 전 확인']||comparison.counts['수정 후 확인']">번호가 잘못됐거나 대조할 행이 없는 오류는 전후를 연결할 수 없어 따로 표시합니다.</small>
      <small v-else-if="comparison.after===0">수정본에 남은 오류가 없습니다.</small>
      <small v-else>상태를 누르면 해당 내역만 보입니다. 전체 목록에는 해결한 오류도 포함됩니다.</small>
    </template>
    <div v-if="all.length" class="filters">
      <label>오류 유형
        <select v-model="kind">
          <option value="">전체 ({{issues.length.toLocaleString()}})</option>
          <option v-for="[name,count] in kinds" :key="name" :value="name">{{name}} ({{count.toLocaleString()}})</option>
        </select>
      </label>
      <label>엑셀 행 번호<input type="search" inputmode="numeric" maxlength="5" placeholder="예) 3" v-model="excel"></label>
    </div>
    <div v-if="all.length" class="results">
      <span role="status">{{matches.length?'검색 결과 '+matches.length.toLocaleString()+'건':'조건에 맞는 오류가 없습니다.'}}</span>
      <button :disabled="!kind&&!excel&&!state" @click="selectState()">조건 초기화</button>
    </div>
    <ul v-if="matches.length" ref="list" aria-label="오류 목록">
      <li v-for="(issue,i) in visible" :key="start+i">
        <div :id="prefix+'-'+(start+i)">
          <strong><span v-if="issue.state" class="state" :data-state="issue.state">{{issue.state}}</span>{{issue.kind}}</strong>
          <span v-if="issue.group" class="group">{{issue.group}}번 그룹</span>
          <small>{{location(issue)}}<template v-if="issue.row"> · 원본 {{issue.row}}행</template></small>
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
    <button :disabled="saving" @click="emit('save')"><Download/>{{saving?'검토표 만드는 중':comparison?'전후 비교 엑셀 저장':'전체 오류 엑셀 저장'}}</button>
    <small>검색 조건과 관계없이 {{comparison?'전후 내역':'오류'}} {{all.length.toLocaleString()}}건을 저장합니다. 좌표와 원본 속성값은 제외합니다.</small>
  </section>
</template>

<style scoped>
.review{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:13px}
.states{display:flex;flex-wrap:wrap;gap:4px}
.states button{flex:1 1 28%;font-size:13px;padding:4px}
.states button[aria-pressed=true]{color:var(--action);background:var(--selected);border-color:currentColor}
.state{display:inline-block;color:var(--action);margin-right:8px}
.state[data-state="잔여"]{color:var(--secondary)}
.state[data-state="해결"]{color:var(--park)}
.state[data-state="신규"]{color:var(--issue-new)}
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
