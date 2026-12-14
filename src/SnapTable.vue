<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,X,ScanSearch,Table2} from 'lucide-vue-next'
import {tableKeys,type Layer,type SourceRow} from './snap'

const props=defineProps<{layer:Layer,jump?:{row:number},selected:number[],busy:string,error:string,available:boolean,projected:boolean}>()
const emit=defineEmits<{close:[],select:[ids:number[]],zoom:[],save:[format:'gpkg'|'shp']}>()
const query=ref(''),field=ref(-1),page=ref(0),only=ref(false)
const body=ref<HTMLElement>()
const size=25
const all=computed(()=>props.layer.rows||[])
const keys=computed(()=>tableKeys(all.value))
const fields=computed(()=>keys.value.slice(0,256))
const chosen=computed(()=>new Set(props.selected))
function text(value:unknown):string{
  if(value instanceof Uint8Array)return '바이너리 '+value.byteLength+' B'
  if(value==null)return ''
  if(typeof value==='object'){
    try{return JSON.stringify(value)}catch{return '복합 속성'}
  }
  return String(value)
}
function cell(row:SourceRow,key:string){return Object.hasOwn(row.values,key)?text(row.values[key]):''}
const matches=computed(()=>{
  const q=query.value.trim().toLowerCase()
  const result:number[]=[]
  all.value.forEach((row,i)=>{
    if(only.value&&(row.face===undefined||!chosen.value.has(row.face)))return
    if(q){
      const contains=(v:unknown)=>text(v).toLowerCase().includes(q)
      if(field.value>=0?!contains(cell(row,fields.value[field.value])):
        !(contains(row.fid??i+1)||Object.values(row.values).some(contains)))return
    }
    result.push(i)
  })
  return result
})
const valid=computed(()=>matches.value.flatMap(i=>all.value[i].face??[]))
const pages=computed(()=>Math.max(1,Math.ceil(matches.value.length/size)))
const visible=computed(()=>matches.value.slice(page.value*size,(page.value+1)*size))
watch([query,field,only],()=>page.value=0)
watch(pages,n=>page.value=Math.min(page.value,n-1))
watch(()=>props.jump,async jump=>{
  if(!jump)return
  query.value=''
  field.value=-1
  only.value=false
  await nextTick()
  page.value=Math.floor((jump.row-1)/size)
  await nextTick()
  const input=body.value?.querySelector<HTMLInputElement>('tr[aria-current="true"] input')
  input?.focus({preventScroll:true})
  input?.scrollIntoView({block:'center',inline:'nearest'})
},{immediate:true})
function toggle(id?:number){
  if(id===undefined)return
  const next=new Set(chosen.value)
  if(!next.delete(id))next.add(id)
  emit('select',[...next])
}
</script>
<template>
  <section class="attributes" aria-label="속성표">
    <div class="table-tools">
      <strong :title="layer.name"><Table2/>{{layer.name}}</strong>
      <span aria-live="polite">{{matches.length}}행 · 선택 {{selected.length}}</span>
      <button aria-label="선택 영역 확대" title="선택 영역 확대" :disabled="!selected.length||!projected" @click="emit('zoom')"><ScanSearch/></button>
      <button aria-label="속성표 닫기" title="속성표 닫기" @click="emit('close')"><X/></button>
    </div>
    <div class="table-tools find">
      <select v-model="field" aria-label="검색 필드"><option :value="-1">모든 필드</option><option v-for="(k,i) in fields" :key="k" :value="i">{{k.slice(0,100)}}</option></select>
      <input type="search" v-model="query" aria-label="속성 검색" maxlength="160" placeholder="속성값 검색">
      <button :disabled="!valid.length" @click="emit('select',valid)">검색 결과 선택</button>
      <button :aria-pressed="only" @click="only=!only">선택만 보기</button>
      <button :disabled="!selected.length" @click="emit('select',[])">선택 해제</button>
    </div>
    <div v-if="error||busy||!available||keys.length>256" role="status">{{error||busy||(!available?'레이어를 표시하고 좌표계를 확인하세요.':'처음 256개 필드까지 표시합니다.')}}</div>
    <div ref="body" class="table-body">
      <table>
        <thead><tr><th>행 / ID</th><th v-for="k in fields" :key="k">{{k.slice(0,100)}}</th></tr></thead>
        <tbody>
          <tr v-for="i in visible" :key="i" :aria-current="jump?.row===i+1?'true':undefined" :aria-selected="chosen.has(all[i].face??-1)" @click="toggle(all[i].face)">
            <td><input type="checkbox" :aria-label="(i+1)+'행 선택'" :checked="chosen.has(all[i].face??-1)" :disabled="all[i].face===undefined" @click.stop @change="toggle(all[i].face)">{{all[i].fid??i+1}} {{all[i].face===undefined?'도형 없음':''}}</td>
            <td v-for="k in fields" :key="k" :title="cell(all[i],k).slice(0,2048)">{{cell(all[i],k).slice(0,512)}}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!matches.length">해당하는 행이 없습니다.</p>
    </div>
    <div class="table-tools">
      <button aria-label="이전 행" :disabled="!page" @click="page--"><ChevronLeft/></button>{{page+1}} / {{pages}}
      <button aria-label="다음 행" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
      <button class="save" :disabled="!selected.length||!!busy||!projected||!layer.xyOnly" @click="emit('save','gpkg')">선택 GeoPackage</button>
      <button :disabled="!selected.length||!!busy||!projected||!layer.xyOnly" @click="emit('save','shp')">선택 SHP</button>
    </div>
  </section>
</template>
<style scoped>
.attributes{position:absolute;inset:auto 0 0;z-index:2;display:flex;flex-direction:column;height:var(--dock);padding:8px;gap:4px;font-size:13px;background:var(--paper);border-top:2px solid var(--action);overflow:auto}
.table-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.table-tools strong{display:block;margin-right:auto;flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
strong svg{vertical-align:middle;margin-right:8px;color:var(--action)}
button,input,select{padding:4px 8px;min-height:32px;margin:0}
button[aria-pressed=true],.save:enabled{background:var(--selected);color:var(--action);border-color:var(--primary)}
.save{margin-left:auto}
.find select{width:min(30%,145px)}
.find input{flex:1;min-width:96px}
.table-body{overflow:auto;flex:1;min-height:72px;border:1px solid var(--edge)}
table{border-spacing:0;text-align:left;width:100%;white-space:nowrap}
th,td{max-width:230px;padding:8px;text-overflow:ellipsis;overflow:hidden;border-right:1px solid var(--edge);border-bottom:1px solid var(--edge)}
th{position:sticky;top:0;background:var(--surface);z-index:1}
td:first-child,th:first-child{position:sticky;left:0;max-width:154px;background:inherit}
th:first-child{background:var(--surface);z-index:2}
tbody tr{background:var(--paper);cursor:pointer}
tr[aria-current=true]{outline:2px solid var(--action);outline-offset:-2px}
tr[aria-current=true],tr[aria-selected=true],tr:hover{background:var(--selected)}
tr[aria-selected=true] td:first-child{color:var(--action);font-weight:700}
input[type=checkbox]{width:16px;height:16px;min-height:0;vertical-align:middle;margin-right:8px;accent-color:var(--action)}
[role=status]{color:var(--secondary)}
@container(max-width:650px){
  .attributes{font-size:12px;padding:4px}
  .table-tools{gap:4px}
  button{padding:4px}
  .find{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
  .find select{width:100%}
  .find input{grid-column:span 2}
  .find button{min-height:38px}
}
</style>
