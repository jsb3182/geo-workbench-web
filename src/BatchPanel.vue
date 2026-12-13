<script setup lang="ts">
import {computed,ref,shallowRef,watch,onBeforeUnmount} from 'vue'
import {FileSpreadsheet,MapPin,LocateFixed,Link2,RefreshCw,ChevronLeft,ChevronRight} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {guessColumn,indexParcels,joinRow,properties,review,type Result,type SheetData} from './tableJoin'
import {feature} from './geo'
import {request} from './api'

const props=defineProps<{active:boolean,real:boolean,kind:string,token:string,shared:boolean,district:string,sources:{name:string,features:Feature[]}[]}>()
const emit=defineEmits<{draw:[rows:Feature[]],focus:[f:Feature],snap:[],parcels:[]}>()
const sheet=shallowRef<SheetData>(),column=ref(''),target=ref(0),field=ref(''),region=ref(''),hint=ref('')
const fileName=ref(''),error=ref(''),busy=ref(''),progress=ref(0)
const results=shallowRef<Result[]>([]),changes=ref<Record<number,string>>({})
const labels=['전체','성공','중복','미일치','실패'] as const
const filter=ref<typeof labels[number]>('전체'),page=ref(0),size=20
const operation=ref<'join'|'points'>('join')
const source=computed(()=>props.sources[target.value])
const fields=computed(()=>{
  const keys=new Set<string>()
  for(const f of source.value?.features||[]){
    for(const k of Object.keys(f.properties||{})){
      if(k&&k.length<=160)keys.add(k)
      if(keys.size>=256)return [...keys]
    }
  }
  return [...keys]
})
const filtered=computed(()=>results.value.filter(r=>filter.value==='전체'||r.status===filter.value))
const shown=computed(()=>filtered.value.slice(page.value*size,(page.value+1)*size))
const count=(label:string)=>label==='전체'?results.value.length:results.value.filter(r=>r.status===label).length
const found=computed(()=>results.value.filter(r=>r.feature).length)
let generation=0,worker:Worker|undefined,timer=0
function stop(){
  generation++
  clearTimeout(timer)
  worker?.terminate()
  worker=undefined
  busy.value=''
}
function clear(){
  stop()
  error.value=''
  progress.value=0
  results.value=[]
  changes.value={}
  filter.value='전체'
  page.value=0
  emit('draw',[])
}
watch(()=>source.value?.features,()=>{
  if(target.value>=props.sources.length)target.value=0
  const names=fields.value
  field.value=names.find(k=>/^(지번주소|주소|지번|jibun|address|name)$/i.test(k))||guessColumn(names)
  region.value=target.value===0?props.district:''
  clear()
},{immediate:true})
watch([field,column,region,hint,()=>props.kind,()=>props.real,()=>props.token],clear,{flush:'sync'})
watch(()=>props.active,on=>{if(!on&&busy.value)stop()})
onBeforeUnmount(stop)
function task(data:{file:File}|{records:Record<string,string|number>[],format:'csv'|'xlsx'}){
  if(busy.value)return
  error.value=''
  busy.value='file' in data?'파일 읽는 중':'보고서 만드는 중'
  const failed=()=>{stop();error.value='표를 처리할 수 없습니다. 파일 형식과 크기를 확인하세요.'}
  try{
    worker=new Worker(new URL('./table.worker.ts',import.meta.url),{type:'module'})
    worker.onerror=failed
    worker.onmessage=({data:response})=>{
      stop()
      if(response.error){error.value=response.error;return}
      if('file' in data){
        sheet.value=response.sheet
        column.value=guessColumn(response.sheet.fields)
        fileName.value=data.file.name
      }else{
        const link=document.createElement('a')
        link.href=URL.createObjectURL(new Blob([response.bytes]))
        link.download='공간연계-'+filter.value+'.'+data.format
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),5000)
      }
    }
    timer=window.setTimeout(failed,30000)
    worker.postMessage(data)
  }catch{failed()}
}
function upload(e:Event){
  const picker=e.target as HTMLInputElement,file=picker.files?.[0]
  if(!file)return
  picker.value=''
  clear()
  sheet.value=undefined
  column.value=''
  fileName.value=''
  task({file})
}
function report(format:'csv'|'xlsx'){
  // 보고서 작업자에는 도형과 공간자료 원본 속성을 복사하지 않는다.
  task({format,records:filtered.value.map(properties)})
}
function publish(next:Result[]){
  results.value=review(next)
  page.value=0
  if(!filtered.value.length)filter.value='전체'
  const features:Feature[]=[]
  for(const r of filtered.value){
    if(!r.feature||r.status==='중복'&&r.feature.geometry.type!=='Point')continue
    features.push(feature(r.feature.geometry,properties(r)))
  }
  emit('draw',features)
}
function choose(label:typeof labels[number]){
  filter.value=label
  page.value=0
  publish(results.value)
}
async function processRows(action:'join'|'points',retry=false){
  if(!sheet.value||busy.value)return
  if(action==='join'&&region.value&&!/^\d{10}$/.test(region.value)){
    error.value='법정동 코드는 10자리로 입력하세요.';return
  }
  const run=++generation
  error.value=''
  const next=retry?results.value.slice():[]
  const rows=retry?filtered.value.map(r=>r.row):sheet.value.rows
  const index=indexParcels(action==='join'?source.value?.features||[]:[],field.value)
  const points=new Map<string,Feature|null>()
  progress.value=0
  busy.value='처리 중'
  try{
    for(const row of rows){
      const value=(changes.value[row.line]??row.values[column.value]).trim()
      const query=hint.value.trim()&&value&&!value.startsWith(hint.value.trim())?hint.value.trim()+' '+value:value
      let result=joinRow(row,query,index,region.value)
      if(action==='points'&&result.status!=='실패'){
        if(!points.has(query)){
          try{
            const p=await request('/geocode',{address:query,type:props.kind},props.token)
            points.set(query,feature({type:'Point',coordinates:[p.lon,p.lat]},p))
          }catch{points.set(query,null)}
          if(run!==generation)return
        }
        const point=points.get(query)
        result=point?{row,query,status:'성공',reason:'',feature:point,method:'주소 조회'}:
          {row,query,status:'미일치',reason:'주소를 찾지 못했습니다.'}
      }
      next[row.line-2]=result
      progress.value++
      if(progress.value%500===0)await new Promise(resolve=>setTimeout(resolve,0))
      if(run!==generation)return
    }
    operation.value=action
    if(!retry)filter.value='전체'
    publish(next)
  }catch{error.value='처리 중 오류가 발생했습니다. 입력 자료를 확인하세요.'}
  finally{if(run===generation)busy.value=''}
}
</script>
<template>
  <section class="batch" aria-label="엑셀과 공간자료 연계">
    <label class="pick"><FileSpreadsheet/>주소 파일 (.csv 또는 .xlsx)<input v-if="active" type="file" :disabled="!!busy" accept=".csv,.xlsx" @change="upload"></label>
    <p v-if="!sheet">첫 행에 열 이름을 넣으세요. CSV와 Excel 첫 시트를 이 기기에서 읽습니다. PNU는 19자리 텍스트로 저장하세요.</p>
    <p role="alert" v-if="error">{{error}}</p>
    <div class="heading" v-if="busy"><span role="status">{{busy}} {{progress||''}}</span><button @click="stop">중단</button></div>
    <template v-if="sheet">
      <p class="file">{{fileName}} · {{sheet.rows.length}}행</p>
      <fieldset :disabled="!!busy">
        <label>주소 열<select v-model="column"><option v-for="k in sheet.fields" :key="k">{{k}}</option></select></label>
        <label>지역 단서 (선택)<input v-model="hint" maxlength="70" placeholder="예) 서울특별시 중구"></label>
        <div class="heading"><h2>필지 연결</h2><button class="link" @click="emit('snap')">도면 불러오기</button></div>
        <label>연결 레이어<select v-model="target"><option v-for="(s,i) in sources" :key="i" :value="i">{{s.name}}</option></select></label>
        <template v-if="source?.features.length">
          <label>공간자료 열<select v-model="field"><option v-for="k in fields" :key="k">{{k}}</option></select></label>
          <label>법정동 코드 (지번만 있을 때)<input maxlength="10" v-model.trim="region" inputmode="numeric" placeholder="10자리"></label>
          <button class="primary" @click="processRows('join')"><Link2/>필지 연결</button>
          <p>주소 열과 공간자료 열을 대조합니다. PNU가 있으면 번호로 연결합니다.</p>
        </template>
        <template v-else><p>검색한 필지나 스냅 검수에서 불러온 도면을 선택하세요.</p><button class="wide" @click="emit('parcels')">필지 검색으로 이동</button></template>
        <button v-if="!real" class="wide" @click="processRows('points')"><MapPin/>일괄 지오코딩</button>
      </fieldset>
      <template v-if="results.length">
        <p v-if="operation==='points'">{{results.length}} / {{sheet.rows.length}}건 처리, 성공 {{Math.round(found/results.length*100)}}%, 실패 {{results.length-found}}건</p>
        <div class="heading"><h2>행별 결과</h2><span>{{filtered.length}} / {{results.length}}행</span></div>
        <div class="filters" role="group" aria-label="처리 상태">
          <button v-for="l in labels" :key="l" :aria-pressed="filter===l" @click="choose(l)" :disabled="!!busy">{{l}} {{count(l)}}</button>
        </div>
        <p>입력값을 고친 뒤 다시 처리하세요. 원본 열은 유지합니다.</p>
        <div class="records">
          <div v-for="r in shown" :key="r.row.line" class="record">
            <span>{{r.row.line}}행 · {{r.status}}</span>
            <button v-if="r.feature" :aria-label="r.row.line+'행 지도 보기'" @click="emit('focus',r.feature)"><LocateFixed/></button>
            <input :aria-label="r.row.line+'행 수정'" maxlength="300" :disabled="!!busy" :value="changes[r.row.line]??r.row.values[column]" @input="changes[r.row.line]=($event.target as HTMLInputElement).value">
            <small>{{r.reason||r.method}}</small>
          </div>
        </div>
        <div v-if="filtered.length>size" class="heading">
          <button aria-label="이전 결과" :disabled="!page" @click="page--"><ChevronLeft/></button>{{page+1}} / {{Math.ceil(filtered.length/size)}}
          <button aria-label="다음 결과" :disabled="(page+1)*size>=filtered.length" @click="page++"><ChevronRight/></button>
        </div>
        <button class="wide" :disabled="!filtered.length||!!busy" @click="processRows(operation,true)"><RefreshCw/>표시한 행 다시 처리</button>
        <div class="row"><button :disabled="!filtered.length||!!busy" @click="report('xlsx')">Excel 결과</button><button :disabled="!filtered.length||!!busy" @click="report('csv')">CSV 결과</button></div>
        <p>표는 현재 필터 전체를 저장합니다. 필지 파일에는 성공한 면만 한 번씩 담습니다.</p>
      </template>
    </template>
  </section>
</template>
<style scoped>
.batch{border-top:1px solid var(--edge);margin-top:12px;padding-top:12px}
fieldset{border:0;padding:0;margin:0;min-width:0}
.pick svg{vertical-align:middle;margin-right:8px;color:var(--action)}
.pick input{font-size:13px;padding:8px}
p{font-size:13px;margin:8px 0 12px}
p[role=alert]{color:var(--error)}
.file{color:var(--action);font-weight:600}
.link{border:none;color:var(--action);font-size:13px;padding:4px}
.heading{margin:12px 0 8px}
.wide{width:100%;color:var(--action);margin-bottom:8px}
.filters{display:flex;gap:4px;flex-wrap:wrap}
.filters button{padding:4px 8px;font-size:13px}
.filters [aria-pressed=true]{border-color:var(--primary);background:var(--selected);color:var(--action)}
.records{max-height:300px;overflow:auto;margin-bottom:12px}
.record{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:4px;padding:8px 4px;border-top:1px solid var(--edge)}
.record span{font-weight:650}
.record input,.record small{grid-column:1/-1;margin:0}
.record small{color:var(--secondary);font-size:13px}
.record button{padding:4px;border:0;color:var(--action)}
</style>
