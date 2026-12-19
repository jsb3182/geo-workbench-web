<script setup lang="ts">
import {computed,ref,shallowRef,watch,onBeforeUnmount,nextTick} from 'vue'
import {FileSpreadsheet,MapPin,LocateFixed,Link2,RefreshCw,ChevronLeft,ChevronRight} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {guessColumn,indexParcels,joinRow,properties,review,type Result,type Row,normalize,pnuPattern,type SheetData} from './tableJoin'
import {feature} from '../../core/geo'
import {lookup,parcelId,BatchPause,type Action,type LookupCache} from './tableLookup'
import {request} from '../../api/client'
import {publicRemaining,publicBatchLimit} from '../../api/vworld'

const props=defineProps<{active:boolean,real:boolean,kind:string,token:string,shared:boolean,district:string,sources:{name:string,features:Feature[]}[]}>()
const emit=defineEmits<{draw:[rows:Feature[]],focus:[f:Feature],snap:[],parcels:[],settings:[]}>()
const sheet=shallowRef<SheetData>(),column=ref(''),target=ref(0),field=ref(''),region=ref(''),hint=ref('')
const fileName=ref(''),error=ref(''),busy=ref(''),progress=ref(0)
const results=shallowRef<Result[]>([]),changes=ref<Record<number,string>>({})
const dirty=ref(false)
const labels=['전체','성공','중복','미일치','실패'] as const
const filter=ref<typeof labels[number]>('전체'),page=ref(0),size=20
const total=ref(0)
const operation=ref<Action>('join')
const agreed=ref(false)
type Batch={action:Action,rows:Row[],next:Result[],cache:LookupCache}
const pending=shallowRef<Batch>()
const pauseReason=ref('')
const exhausted=computed(()=>props.real&&props.shared&&!publicRemaining.value)
const paused=computed(()=>pending.value&&busy.value!=='처리 중'?pending.value:undefined)
const known=new Map<string,Feature>()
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
  const interrupted=pending.value&&busy.value==='처리 중'
  generation++
  agreed.value=false
  clearTimeout(timer)
  worker?.terminate()
  worker=undefined
  busy.value=''
  if(interrupted)pause('조회가 중단되었습니다.')
}
function clear(){
  pending.value=undefined
  stop()
  error.value=''
  progress.value=0
  results.value=[]
  changes.value={}
  dirty.value=false
  filter.value='전체'
  page.value=0
  emit('draw',[])
}
// 다른 메뉴에서 검색한 경계가 바뀌어도 브이월드 조회가 쓰는 행과 조건은 유지한다.
const independent=()=>!!pending.value||props.real&&operation.value!=='join'&&results.value.length>0
watch(()=>source.value?.features,()=>{
  if(target.value>=props.sources.length)target.value=0
  const names=fields.value
  field.value=names.find(k=>/^(지번주소|주소|지번|jibun|address|name)$/i.test(k))||guessColumn(names)
  if(independent())return
  region.value=target.value===0?props.district:''
  clear()
},{immediate:true})
watch(field,()=>{if(!independent())clear()},{flush:'sync'})
watch(region,clear,{flush:'sync'})
watch(()=>props.token,()=>{
  stop()
  if(!pending.value)return
  pauseReason.value='인증키가 변경되었습니다.'
  const cache=pending.value.cache
  for(const [key,answer] of cache)if(answer.status==='실패')cache.delete(key)
},{flush:'sync'})
watch([column,hint,()=>props.kind,()=>props.real],()=>{known.clear();clear()},{flush:'sync'})
watch(()=>props.active,on=>{if(!on)stop()})
onBeforeUnmount(stop)
function task(data:{file:File}|{records:Record<string,string|number>[],format:'csv'|'xlsx'}){
  if(busy.value)return
  error.value=''
  busy.value='file' in data?'파일 읽는 중':'보고서 만드는 중'
  const failed=()=>{stop();error.value='표를 처리할 수 없습니다. 파일 형식과 크기를 확인하세요.'}
  try{
    worker=new Worker(new URL('./table.worker.ts',import.meta.url),{type:'module'})
    worker.onerror=failed
    const run=generation
    worker.onmessage=({data:response})=>{
      if(run!==generation)return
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
  known.clear()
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
  dirty.value=false
  results.value=review(next)
  page.value=0
  if(!filtered.value.length)filter.value='전체'
  drawResults()
}
function drawResults(){
  const features:Feature[]=[]
  for(const r of filtered.value){
    if(!r.feature||r.status==='중복'&&r.feature.geometry.type!=='Point')continue
    features.push(feature(r.feature.geometry,properties(r)))
  }
  emit('draw',features)
}
function edit(line:number,event:Event){
  changes.value[line]=(event.target as HTMLInputElement).value
  agreed.value=false
  if(!dirty.value)emit('draw',[])
  dirty.value=true
}
function choose(label:typeof labels[number]){
  filter.value=label
  page.value=0
  agreed.value=false
  drawResults()
}
const needsConsent=computed(()=>props.real&&operation.value!=='join')
const heading=ref<HTMLElement>()
function submitValue(row:Row){
  const value=(changes.value[row.line]??row.values[column.value]).trim()
  const prefix=hint.value.trim()
  const query=prefix&&value&&!value.startsWith(prefix)&&!pnuPattern.test(value)?prefix+' '+value:value
  return {value,query}
}
function publishBatch(job:Batch){
  // 재처리 중 이전 좌표가 섞이지 않도록 완료된 결과만 원본 행 순서로 모은다.
  const complete=job.next.filter(Boolean)
  if(job.action==='points'){
    known.clear()
    for(const r of complete)if(r.feature)known.set(normalize(r.query),r.feature)
  }
  operation.value=job.action
  publish(complete)
}
function pause(message:string){
  if(!pending.value)return
  pauseReason.value=message
  publishBatch(pending.value)
}
function abandon(){
  pending.value=undefined
  agreed.value=false
}
function processRows(action:Action,retry=false){
  if(!sheet.value||busy.value||pending.value||!props.active)return
  if(action!=='points'&&region.value&&!/^\d{10}$/.test(region.value)){
    error.value='법정동 코드는 10자리로 입력하세요.';return
  }
  if(action!=='join'&&props.real&&!agreed.value)return
  const rows=retry?filtered.value.map(r=>r.row):sheet.value.rows
  const next:Result[]=[]
  if(retry){
    const redo=new Set(rows.map(r=>r.line))
    for(const r of results.value)if(!redo.has(r.row.line))next[r.row.line-2]=r
  }else filter.value='전체'
  progress.value=0
  total.value=rows.length
  const job:Batch={action,rows,next,cache:new Map()}
  if(action!=='join'&&props.real)pending.value=job
  execute(job)
}
async function execute(job:Batch){
  if(busy.value||!props.active)return
  const {action,rows,next,cache}=job
  if(action!=='join'&&props.real&&!agreed.value)return
  agreed.value=false
  const run=++generation
  error.value=''
  const index=indexParcels(action==='join'?source.value?.features||[]:[],field.value)
  const resolve=lookup({token:props.token,kind:props.kind,real:props.real,shared:props.shared,current:()=>run===generation,
    local:address=>request('/geocode',{address,type:props.kind},props.token)},cache)
  busy.value='처리 중'
  try{
    while(progress.value<rows.length){
      const row=rows[progress.value]
      const {value,query}=submitValue(row)
      const id=parcelId(value,region.value,known.get(normalize(query)))
      let result:Result
      if(action==='join'){
        result=joinRow(row,query,index,region.value)
        if(result.status==='미일치'&&id){
          result={...joinRow(row,id,index),query}
        }
      }else{
        result=await resolve(action,row,value,query,id)
        if(run!==generation)return
      }
      next[row.line-2]=result
      progress.value++
      if(progress.value%500===0&&progress.value<rows.length)await new Promise(resolve=>setTimeout(resolve,0))
      if(run!==generation)return
    }
    pending.value=undefined
    publishBatch(job)
    nextTick(()=>heading.value?.scrollIntoView({block:'nearest'}))
  }catch(e){
    if(run!==generation)return
    if(e instanceof BatchPause)pause(e.message)
    else{
      error.value='처리 중 오류가 발생했습니다. 입력 자료를 확인하세요.'
      pause('조회가 중단되었습니다.')
    }
  }finally{if(run===generation)busy.value=''}
}
</script>
<template>
  <section class="batch" aria-label="엑셀과 공간자료 연계">
    <label class="pick"><FileSpreadsheet/>주소 파일 (.csv 또는 .xlsx)<input v-if="active" type="file" :disabled="!!busy" accept=".csv,.xlsx" @change="upload"></label>
    <p v-if="!sheet">첫 행에 열 이름을 넣으세요. CSV와 Excel 첫 시트를 이 기기에서 읽습니다. PNU는 19자리 텍스트로 저장하세요.</p>
    <p v-if="!sheet">파일은 20MB까지, 표는 1만 행과 256열 이내에서 총 50만 셀까지 지원합니다.<br><a href="./guides/geocoding/#batch" target="_blank" rel="noopener">엑셀과 공간자료 연결 방법</a></p>
    <p role="alert" v-if="error">{{error}}</p>
    <div class="heading" v-if="busy"><span role="status">{{busy}} {{busy==='처리 중'?progress+' / '+total+'행':''}}</span><button @click="stop">중단</button></div>
    <progress v-if="busy==='처리 중'" :max="total" :value="progress" aria-label="행 처리 진행률"/>
    <template v-if="sheet">
      <p class="file">{{fileName}} · {{sheet.rows.length}}행</p>
      <fieldset :disabled="!!busy">
        <label>주소 열<select v-model="column"><option v-for="k in sheet.fields" :key="k">{{k}}</option></select></label>
        <label>지역 단서 (선택)<input v-model="hint" maxlength="70" placeholder="예) 서울특별시 중구"></label>
        <div class="heading"><h2>필지 연결</h2><button class="link" @click="emit('snap')">도면 불러오기</button></div>
        <label>연결 레이어<select v-model="target"><option v-for="(s,i) in sources" :key="i" :value="i">{{s.name}}</option></select></label>
        <label>법정동 코드 (지번만 있을 때)<input maxlength="10" v-model.trim="region" inputmode="numeric" placeholder="10자리"></label>
        <template v-if="source?.features.length">
          <label>공간자료 열<select v-model="field"><option v-for="k in fields" :key="k">{{k}}</option></select></label>
          <button class="primary" :disabled="!!pending" @click="processRows('join')"><Link2/>필지 연결</button>
          <p>주소 열과 공간자료 열을 대조합니다. PNU가 있으면 번호로 연결합니다.</p>
        </template>
        <template v-else><p>검색한 필지나 스냅 검수에서 불러온 도면을 선택하세요.</p><button class="wide" @click="emit('parcels')">필지 검색으로 이동</button></template>
        <template v-if="real">
          <h2>브이월드 조회</h2>
          <p>선택한 열과 지역 단서로 {{kind==='PARCEL'?'지번주소':'도로명주소'}}를 조회합니다. 이름이나 연락처가 섞인 열은 선택하지 마세요. 필지 조회에는 PNU만 보냅니다.</p>
          <p v-if="shared" class="usage">공용 키 일괄 조회 <strong>잔여 {{publicRemaining}}회 / {{publicBatchLimit}}회</strong></p>
          <p v-if="shared">이 탭에서 주소·장소·공간자료·건물 WFS를 요청할 때마다 1회 차감합니다. 실패·추가 페이지도 포함합니다.</p>
          <p v-else>개인 키로 한 번에 서로 다른 값 1,000개까지 조회합니다.</p>
          <p v-if="exhausted">열쇠 버튼에서 개인 키를 설정한 뒤 다시 동의하세요. 완료한 행은 유지됩니다.</p>
          <label class="agree"><input type="checkbox" aria-label="브이월드 전송 동의" :disabled="exhausted" v-model="agreed">이번 조회에 필요한 값 전송에 동의합니다.</label>
        </template>
        <section v-if="paused" class="resume" aria-label="일괄 조회 진행">
          <h3>{{paused.action==='points'?'주소':'PNU'}} 조회 일시 중지</h3>
          <p role="status">완료 {{progress}}행 · 남은 {{total-progress}}행 · 다음 {{paused.rows[progress].line}}행</p>
          <p>{{pauseReason}} 다시 동의하면 미완료 행부터 이어갑니다.</p>
          <button class="primary" :disabled="!agreed||exhausted" @click="execute(paused)">남은 행 이어서 조회</button>
          <button class="wide" @click="emit('settings')">키 설정 열기</button>
          <button class="wide" @click="abandon">남은 작업 취소</button>
          <p><template v-if="results.length">완료한 결과는 아래에서 저장할 수 있습니다. </template>파일·조회 조건 변경이나 새로고침 시 진행 기록이 사라집니다.</p>
        </section>
        <button v-if="!paused" class="wide" :disabled="real&&(!agreed||exhausted)" @click="processRows('points')"><MapPin/>일괄 지오코딩</button>
        <button v-if="real&&!paused" class="wide" :disabled="!agreed||exhausted" @click="processRows('online')"><Link2/>PNU 필지 조회</button>
        <p v-if="real&&!paused">필지 고유번호(PNU)로 경계를 조회합니다. 법정동 코드와 지번을 조합하거나 주소 조회에서 받은 번호도 쓸 수 있습니다.</p>
      </fieldset>
      <template v-if="results.length">
        <p v-if="operation==='points'">{{results.length}} / {{sheet.rows.length}}건 처리, 성공 {{Math.round(found/results.length*100)}}%, 실패 {{results.length-found}}건</p>
        <div ref="heading" class="heading"><h2>행별 결과</h2><span>{{filtered.length}} / {{results.length}}행</span></div>
        <div class="filters" role="group" aria-label="처리 상태">
          <button v-for="l in labels" :key="l" :aria-pressed="filter===l" @click="choose(l)" :disabled="!!busy||dirty">{{l}} {{count(l)}}</button>
        </div>
        <p v-if="!filtered.length">이 상태에 해당하는 행이 없습니다.</p>
        <p v-else-if="dirty" role="status">수정한 값을 다시 처리한 뒤 저장하세요. 원본 열은 유지합니다.</p>
        <p v-else-if="!pending">입력값을 고친 뒤 다시 처리하세요. 원본 열은 유지합니다.</p>
        <div class="records">
          <div v-for="r in shown" :key="r.row.line" class="record">
            <span>{{r.row.line}}행 · {{r.status}}</span>
            <button v-if="r.feature&&!dirty" :aria-label="r.row.line+'행 지도 보기'" @click="emit('focus',r.feature)"><LocateFixed/></button>
            <input :aria-label="r.row.line+'행 수정'" maxlength="300" :disabled="!!busy||!!pending" :value="changes[r.row.line]??r.row.values[column]" @input="edit(r.row.line,$event)">
            <small>{{r.reason||r.method}}</small>
            <small class="number" v-if="r.feature?.properties?.pnu">{{r.feature.properties.pnu}}</small>
          </div>
        </div>
        <div v-if="filtered.length>size" class="heading">
          <button aria-label="이전 결과" :disabled="!page" @click="page--"><ChevronLeft/></button>{{page+1}} / {{Math.ceil(filtered.length/size)}}
          <button aria-label="다음 결과" :disabled="(page+1)*size>=filtered.length" @click="page++"><ChevronRight/></button>
        </div>
        <p v-if="!pending&&needsConsent&&!agreed">다시 조회하려면 위에서 전송에 동의하세요.</p>
        <button v-if="!pending" class="wide" :disabled="!filtered.length||!!busy||(needsConsent&&(!agreed||exhausted))" @click="processRows(operation,true)"><RefreshCw/>표시한 행 다시 처리</button>
        <div class="row"><button :disabled="dirty||!filtered.length||!!busy" @click="report('xlsx')">Excel 결과</button><button :disabled="dirty||!filtered.length||!!busy" @click="report('csv')">CSV 결과</button></div>
        <p>표는 현재 필터 전체를 저장합니다. {{operation==='points'?'점 파일에는 좌표를 찾은 모든 행을 담습니다.':'필지 파일에는 성공한 면만 한 번씩 담습니다.'}}</p>
      </template>
    </template>
  </section>
</template>
<style scoped src="../../design/components/table/BatchPanel.css"></style>
