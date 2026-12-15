<script setup lang="ts">
import {computed,ref,useId,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,LocateFixed} from 'lucide-vue-next'
import type {GroupIssue} from './groupCheck'
import type {IssueReview} from './groupReview'
import type {Change,ChangeState,ReviewStatus} from './groupChanges'
import type {GroupResult,SelectionReport} from './groupCheck.worker'

const props=defineProps<{result:GroupResult,saving:boolean,review?:IssueReview}>()
const emit=defineEmits<{jump:[face:number],save:[],saveSelected:[output:SelectionReport]}>()
const kind=ref(''),excel=ref(''),page=ref(0),state=ref<ChangeState>()
const filter=ref<ReviewStatus|''>(''),onlySelected=ref(false)
const statuses:ReviewStatus[]=['검토 완료','보류','미검토']
const comparison=computed(()=>'changes' in props.result?props.result:undefined)
type Item=GroupIssue&Partial<Pick<Change,'state'|'beforeRow'>>
const all=computed<Item[]>(()=>'changes' in props.result?props.result.changes:props.result.issues)
function reviewable(i:Item):i is Change{return !!i.state&&i.state!=='해결'}
const canReview=computed(()=>props.review&&all.value.some(reviewable))
const issues=computed(()=>state.value?all.value.filter(i=>i.state===state.value):all.value)
function selectState(value?:ChangeState){
  state.value=state.value===value?undefined:value
  excel.value=''
  kind.value=''
}
function reset(){
  selectState()
  filter.value=''
  onlySelected.value=false
}
function showSelection(){
  const next=!onlySelected.value
  if(next)reset()
  onlySelected.value=next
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
  const review=props.review,status=filter.value,selected=onlySelected.value
  if(!kind.value&&!n&&!status&&!selected)return issues.value
  return issues.value.filter(i=>{
    if(kind.value&&i.kind!==kind.value)return false
    if(n&&String(i.excelRow)!==n&&String(i.beforeRow)!==n)return false
    if(!review||(!status&&!selected))return true
    return reviewable(i)&&(!status||review.status(i)===status)&&(!selected||review.selected.has(i))
  })
})
watch(()=>props.result,()=>{reset();page.value=0})
watch([state,kind,excel,filter,onlySelected],()=>page.value=0)
// 일괄 변경 후 마지막 페이지가 사라져도 빈 목록에 머물지 않는다.
watch(()=>matches.value.length,n=>{page.value=Math.min(page.value,Math.max(0,Math.ceil(n/size)-1))})
watch([()=>props.result,state,kind,excel,filter,onlySelected,page],()=>list.value?.scrollTo(0,0))
const start=computed(()=>page.value*size)
const visible=computed(()=>matches.value.slice(start.value,start.value+size))
const targets=computed(()=>visible.value.filter(reviewable))
const onPage=computed(()=>targets.value.filter(i=>props.review?.selected.has(i)).length)
const parcels=computed(()=>props.review?.parcels())
const selectedCount=computed(()=>props.review?.selected.size??0)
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
      <small v-else-if="comparison.counts.해결">해결된 오류는 목록에서 확인만 할 수 있습니다.</small>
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
    <div v-if="canReview" class="by-review">
      <label>검토 상태
        <select v-model="filter" aria-label="검토 상태">
          <option value="">전체</option>
          <option v-for="s in statuses" :key="s">{{s}}</option>
        </select>
      </label>
      <button :disabled="!selectedCount&&!onlySelected" :aria-pressed="onlySelected" @click="showSelection">선택만 보기</button>
    </div>
    <div v-if="all.length" class="results">
      <span role="status">{{matches.length?'검색 결과 '+matches.length.toLocaleString()+'건':'조건에 맞는 오류가 없습니다.'}}</span>
      <button :disabled="!kind&&!excel&&!state&&!filter&&!onlySelected" @click="reset">조건 초기화</button>
    </div>
    <div v-if="canReview&&review" class="batch" role="group" aria-label="선택 오류 검토">
      <div class="batch-row">
        <button :disabled="saving||!targets.length" @click="review.togglePage(targets)">{{targets.length&&onPage===targets.length?'이 페이지 해제':'이 페이지 선택'}}</button>
        <button :disabled="saving||!selectedCount" @click="review.selected.clear();onlySelected=false">선택 해제</button>
      </div>
      <strong role="status">선택 {{selectedCount.toLocaleString()}}건<template v-if="selectedCount>onPage"> · 이 페이지 밖 {{(selectedCount-onPage).toLocaleString()}}건 포함</template></strong>
      <div class="batch-row">
        <button v-for="s in statuses" :key="s" :disabled="saving||!selectedCount" @click="review.setStatus(s)">{{s}}</button>
      </div>
      <small>선택한 항목을 모두 변경합니다. 검토를 마쳐도 오류 건수는 유지됩니다.</small>
    </div>
    <ul v-if="matches.length" ref="list" aria-label="오류 목록">
      <li v-for="(issue,i) in visible" :key="start+i">
        <label v-if="review&&reviewable(issue)" class="pick">
          <input type="checkbox" :checked="review.selected.has(issue)" :disabled="saving"
            :aria-label="(start+i+1)+'번째 오류 선택'" :aria-describedby="prefix+'-'+(start+i)" @change="review.togglePage([issue])">
        </label>
        <div class="description" :id="prefix+'-'+(start+i)">
          <strong><span v-if="issue.state" class="state" :data-state="issue.state">{{issue.state}}</span>{{issue.kind}}</strong>
          <span v-if="review&&reviewable(issue)" class="mark" :data-review="review.status(issue)">{{review.status(issue)}}</span>
          <small><template v-if="issue.group">{{issue.group}}번 그룹 / </template>{{location(issue)}}<template v-if="issue.row"> · 원본 {{issue.row}}행</template></small>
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
    <template v-if="canReview&&parcels">
      <div class="parcel-export" role="group" aria-label="QGIS 검토 필지">
        <div class="results">
          <strong>QGIS로 내보내기</strong>
          <a href="guides/spatial-analysis/#review-parcels" target="_blank" rel="noopener noreferrer" aria-label="QGIS에서 여는 법 (새 탭)">여는 법</a>
        </div>
        <div class="totals" role="status">
          <span>고유 필지 {{parcels.unique.toLocaleString()}}개</span>
          <span>연결 오류 {{parcels.linked.toLocaleString()}}건</span>
          <span>도형 없음 {{parcels.missing.toLocaleString()}}건</span>
        </div>
        <button :disabled="saving||!parcels.unique" @click="emit('saveSelected','groupParcels')"><Download/>검토 필지 GeoPackage 저장</button>
        <small v-if="parcels.unique">경계 좌표(EPSG:5186)와 원본 행 번호를 포함합니다. 오류는 별도 표에 저장됩니다.</small>
        <template v-if="parcels.missing">
          <button :disabled="saving" @click="emit('saveSelected','groupMissing')"><Download/>도형 없는 오류 엑셀 저장</button>
          <small>도형 없는 항목은 GeoPackage에서 제외됩니다. 이 엑셀에 따로 저장하세요.</small>
        </template>
      </div>
      <button class="selected-save" :disabled="saving||!selectedCount" @click="emit('saveSelected','groupSelection')"><Download/>선택 엑셀 저장</button>
      <small>도형 유무와 관계없이 선택한 모든 오류와 검토 상태를 저장합니다. 새 엑셀을 열거나 기준 결과로 돌아가면 검토 표시가 사라집니다.</small>
    </template>
    <button :disabled="saving" @click="emit('save')"><Download/>{{saving?'파일 만드는 중':comparison?'전후 비교 엑셀 저장':'전체 오류 엑셀 저장'}}</button>
    <small>검색 조건과 관계없이 {{comparison?'전후 내역':'오류'}} {{all.length.toLocaleString()}}건을 저장합니다. 좌표와 원본 속성값은 제외합니다.</small>
  </section>
</template>

<style scoped>
.review{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:13px}
.states{display:flex;flex-wrap:wrap;gap:4px}
.states button{flex:1 1 28%;font-size:13px;padding:4px}
.states button[aria-pressed=true],.by-review button[aria-pressed=true]{color:var(--action);background:var(--selected);border-color:currentColor}
.state{display:inline-block;color:var(--action);margin-right:8px}
.state[data-state="잔여"]{color:var(--secondary)}
.state[data-state="해결"]{color:var(--park)}
.state[data-state="신규"]{color:var(--issue-new)}
.filters{display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:8px}
label{display:grid;gap:4px;min-width:0;font-weight:600}
select,input{margin:0;padding:4px 8px;min-width:0;width:100%;height:36px;font-size:13px;font-weight:400}
ul{max-height:clamp(180px,35vh,390px);overflow:auto;list-style:none;margin:0;padding:0;border-top:1px solid var(--edge)}
li,.results,.pages{display:flex;align-items:center;gap:8px;justify-content:space-between}
li{padding:8px 0;border-bottom:1px solid var(--edge);line-height:1.5;overflow-wrap:anywhere}
small{display:block;color:var(--secondary);font-size:13px;line-height:1.5}
.by-review{display:grid;grid-template-columns:minmax(0,1fr) 96px;align-items:end;gap:8px}
.description,.batch-row button{flex:1}
.by-review button,.batch button{font-size:13px;padding:4px 8px;min-height:36px}
.batch{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:8px;background:var(--surface);border-block:1px solid var(--edge)}
.batch-row{display:flex;gap:4px}
.batch strong{font-variant-numeric:tabular-nums}
.pick{display:flex;align-self:stretch;align-items:center;justify-content:center;min-width:24px;cursor:pointer}
.pick input[type=checkbox]{width:17px;height:17px;min-height:0;padding:0;accent-color:var(--action)}
li:has(input:checked){background:var(--selected)}
.mark{display:inline-block;margin-left:8px;font-weight:600;color:var(--secondary)}
.mark[data-review="검토 완료"]{color:var(--park)}
.mark[data-review="보류"]{color:var(--issue-new)}
.parcel-export{display:grid;gap:8px;grid-template-columns:minmax(0,1fr);padding-block:12px;border-block:1px solid var(--edge)}
.parcel-export a{color:var(--action);padding:4px}
.parcel-export button{white-space:normal;word-break:keep-all;padding-inline:4px}
.totals{display:flex;flex-wrap:wrap;gap:4px 12px;color:var(--secondary);font-variant-numeric:tabular-nums}
.selected-save:enabled{color:var(--paper);background:var(--action)}
li button:focus-visible{outline-offset:-3px}
@media(pointer:coarse){.review button,.review input,.review select{min-height:44px}.pick{min-width:32px}}
li button,.results button,.pages button{flex:none;font-size:13px;gap:4px;padding:4px 8px;min-height:34px}
.pages{justify-content:center;font-family:var(--number)}
</style>
