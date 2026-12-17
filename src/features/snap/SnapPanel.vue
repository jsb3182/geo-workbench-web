<script setup lang="ts">
import {computed,ref,shallowRef,shallowReactive,onBeforeUnmount,nextTick,markRaw} from 'vue'
import {FileUp,X,ScanLine,TriangleAlert,ChevronRight,Check,LocateFixed,Eye,EyeOff,ArrowUp,ArrowDown,GripVertical,ScanSearch,Table2} from 'lucide-vue-next'
import SnapProject from './SnapProject.vue'
import SnapCompare from './SnapCompare.vue'
import {downloadFile} from './downloadFile'
import {originalFace,groupColors} from '../analysis/bandSelection'
import {connectedFace,highlightSheet} from '../review/historyMap'
import type {ProjectWork} from './snapProject'
import type {GroupReport} from '../review/useGroupReview'
import SavedGroupsPanel from '../review/SavedGroupsPanel.vue'
import type {SavedGroups} from '../review/savedGroups'
import SnapTable from './SnapTable.vue'
import SnapIntersection from '../analysis/SnapIntersection.vue'
import {makeSheet,visibleRows,type Sheet,type AnalysisSheet} from './snapLayers'
import {feature,shape} from '../../core/geo'
import type {Feature} from 'geojson'
import {overlayNames,type OverlayMode,codes,maxLayers,webLimit,webBudget,type Layer,type Preview,type Review,type Scope,type Task,type Index,type Edit,type Format} from './snap'

const props=defineProps<{local:boolean,offline:boolean,active:boolean}>()
const emit=defineEmits<{openTable:[],fit:[rows:Feature[],reveal?:boolean],draw:[rows:Feature[],zoom?:Feature],save:[record:{issues:number,sync:boolean,afterArea:number}]}>()
const layers=shallowRef<Layer[]>([])
const stack=ref<Sheet[]>([])
const projectEpoch=ref(0),projectBusy=ref(false),analysisBusy=ref(false)
const groupWork=shallowReactive(new WeakSet<Sheet>())
const moving=ref(-1)
const comparing=ref(false)
const jump=ref<{row:number}>()
const highlight=shallowRef<{index:number,faces:number[]}>()
const table=ref(-1),selections=shallowRef<Record<number,number[]>>({})
const overlays=ref<AnalysisSheet[]>([])
const chosen=computed({
  get:()=>selections.value[table.value]??[],
  set:ids=>{jump.value=undefined;selections.value={...selections.value,[table.value]:ids}}
})
const sheet=computed(()=>stack.value.find(v=>v.index===table.value))
const display=computed(()=>{
  if(example.value)return []
  const marked=highlight.value
  const focus=marked?undefined:overlays.value.find(s=>s.parcelFocus)?.parcelFocus
  const sheets=stack.value.map(v=>{
    if(marked?.index===v.index)return highlightSheet(v,marked.faces)
    let selected=table.value===-1&&focus?.index===v.index?focus.ids:undefined
    if(table.value===v.index)selected=jump.value===undefined?chosen.value:[originalFace(layers.value[v.index].rows,jump.value.row)]
    const rows=visibleRows(v)
    const saved=v.saved
    if(selected&&saved?.hidden.length)selected=selected.filter(id=>!saved.hidden.includes(saved.stats.records[id].no))
    return {...v,rows,selected,pickable:table.value===v.index,outlines:table.value===-1&&focus?.index===v.index?focus.outlines:undefined}
  })
  return [...overlays.value.map(s=>({...s,selected:!marked&&table.value===-1?s.selected:undefined})),...sheets]
})
function closeTable(){table.value=-1;jump.value=undefined;highlight.value=undefined}
function openTable(s:Sheet,row?:number){
  highlight.value=undefined
  table.value=s.index
  jump.value=row===undefined?undefined:{row}
  emit('openTable')
  if(row===undefined)locate(s)
  else{
    s.shown=true
    if(s.transparency===100)s.transparency=20
    emit('fit',[s.rows[originalFace(layers.value[s.index].rows,row)]],true)
  }
}
function linked(s:Sheet,face:number){
  const records=s.saved?.stats.records
  return records&&s.rows[face]&&connectedFace(layers.value[s.index]?.rows,records,{face,row:records[face]?.row})!==undefined
}
function highlightFaces(s:Sheet,faces:number[]){
  if(!faces.length){
    if(highlight.value?.index===s.index)highlight.value=undefined
    return
  }
  if(!faces.every(face=>linked(s,face)))return
  // 임시 강조는 속성표와 분석용 선택을 덮어쓰지 않는다.
  closeTable()
  highlight.value={index:s.index,faces}
  emit('fit',faces.map(face=>s.rows[face]),true)
}
function reviewFace(s:Sheet,face?:number){
  if(face===undefined){
    if(highlight.value?.index===s.index)highlight.value=undefined
    if(table.value===s.index)jump.value=undefined
    return
  }
  const saved=s.saved
  if(!saved||!linked(s,face))return
  saved.hidden=saved.hidden.filter(no=>no!==saved.stats.records[face].no)
  // 복원 시 속성 행과 도형 순서가 같은지 확인했다. 원본 행 번호는 별도다.
  openTable(s,face+1)
}
function pickFace(id:number){
  if(projectBusy.value||!sheet.value?.rows[id])return
  chosen.value=chosen.value.includes(id)?chosen.value.filter(n=>n!==id):[...chosen.value,id]
}
function zoomChosen(){
  jump.value=undefined
  if(!sheet.value)return
  sheet.value.shown=true
  if(sheet.value.transparency===100)sheet.value.transparency=20
  emit('fit',chosen.value.map(id=>sheet.value!.rows[id]).filter(Boolean),true)
}
function saveChosen(format:'gpkg'|'shp'){
  const l=layers.value[table.value],ids=new Set(chosen.value)
  if(!l?.xyOnly||!l.rows||!ids.size||!sheet.value?.rows.length)return
  const faces:Layer['faces']=[]
  const rows=l.rows.flatMap((row,i)=>{
    if(row.face===undefined||!ids.has(row.face))return []
    const face=faces.push(l.faces[row.face])-1
    return [{...row,face,fid:row.fid??String(i+1)}]
  })
  if(!rows.length)return
  send({action:'export',format,layers:[{...l,rows,faces,records:undefined}],log:[],selection:true})
}
function move(from:number,to:number){
  moving.value=-1
  if(from<0||from===to||from>=stack.value.length)return
  stack.value.splice(to,0,...stack.value.splice(from,1))
}
function locate(s:Sheet){
  highlight.value=undefined
  s.shown=true
  if(s.transparency===100)s.transparency=20
  const rows=visibleRows(s)
  if(rows.length)emit('fit',rows,true)
}
function fitVisible(){emit('fit',stack.value.filter(s=>s.shown&&s.transparency<100).flatMap(visibleRows))}
const detail=ref<HTMLElement>()
const picker=ref<HTMLInputElement>(),results=ref<HTMLElement>(),alert=ref<HTMLElement>()
const scope=ref<Scope>('all'),sync=ref(false),example=ref(false)
const report=shallowRef<Review>(),preview=shallowRef<Preview>()
const error=ref(''),busy=ref(''),selected=ref(-1),filter=ref(-1),page=ref(0),drag=ref(false)
const anchor=ref(-1),cm=ref(5),note=ref('')
const initial=ref<number>()
const actions=shallowRef<string[][]>([])
const history=shallowRef<Edit[][]>([])
const canApply=computed(()=>!busy.value&&preview.value?.changed&&!example.value&&history.value.length<50)
type Pending={layers:Layer[],undo:boolean,restore:Edit[],entry:string[]}
let pending:Pending|undefined
function resetSession(keepBuffer=false){
  closeTable()
  if(!keepBuffer){
    selections.value={}
    overlays.value=[]
  }
  pending=undefined
  initial.value=undefined
  actions.value=[]
  history.value=[]
  note.value=''
  anchor.value=-1
}
function restoreProject(work:ProjectWork){
  cancel()
  resetSession()
  comparing.value=false
  moving.value=-1
  projectEpoch.value++
  layers.value=work.layers
  stack.value=work.stack
  selections.value=work.selections
  scope.value=work.scope
  sync.value=work.sync
  cm.value=work.cm
  anchor.value=work.anchor
  fitVisible()
}
function decision(state:string){
  const f=report.value!.findings[selected.value]
  return [state,f.type,label(f.a),label(f.b),String(cm.value),String(f.distance),String(f.area),
    String(preview.value!.beforeArea),String(preview.value!.afterArea),note.value.trim()]
}
function mark(state:string){
  if(state==='예외'&&!note.value.trim()){error.value='예외 처리 사유를 입력하세요.';return}
  error.value=''
  actions.value=[...actions.value,decision(state)]
  note.value=''
}
function apply(edits:Edit[],undo=false){
  const restore=edits.map(e=>({...e,geometry:layers.value[e.layer].faces[e.row]}))
  const next=layers.value.map((l,i)=>{
    const changes=edits.filter(e=>e.layer===i)
    if(!changes.length)return l
    const faces=l.faces.slice()
    const vertices=(g:Layer['faces'][number])=>(g.type==='Polygon'?[g.coordinates]:g.coordinates).reduce((sum,p)=>sum+p.reduce((n,r)=>n+r.length,0),0)
    let count=l.vertices||0
    for(const e of changes){
      count+=vertices(e.geometry)-vertices(faces[e.row])
      faces[e.row]=e.geometry
    }
    return {...l,faces,vertices:count,projectEdits:(l.projectEdits??0)+(undo?-1:1)}
  })
  if(!props.local&&next.reduce((n,l)=>n+(l.vertices||0),0)>webBudget.vertices){
    error.value='보정 후 정점 수가 웹 한도인 40만 개를 초과합니다.'
    return
  }
  const entry=undo?['취소','',edits.map(label).join(' / '),'','','','','','','']:decision('보정')
  pending={layers:next,restore,undo,entry}
  runInspection(next)
}
function finishChange(){
  if(!pending)return
  const {layers:next,restore,undo,entry}=pending
  history.value=undo?history.value.slice(0,-1):[...history.value,restore]
  actions.value=[...actions.value,entry]
  layers.value=next
  let start=0
  for(const [index,l] of next.entries()){
    if(restore.some(e=>e.layer===index)){
      const sheet=stack.value.find(s=>s.index===index)!
      sheet.saved=undefined
      sheet.palette=undefined
      sheet.rows=markRaw(report.value!.overview.slice(start,start+l.faces.length).map((g,id)=>({...feature(shape(g)),id})))
    }
    start+=l.faces.length
  }
  selected.value=-1;preview.value=undefined;filter.value=-1;page.value=0;note.value=''
  pending=undefined
}
function download(format:Format){
  const header=['검토','유형','대상','기준','허용오차(cm)','거리(m)','중첩(m²)','대상 원면적(m²)','예상 면적(m²)','사유']
  const log=[header,...actions.value]
  if(format==='csv'||format==='xlsx'){
    for(const f of report.value!.findings){
      log.push(['남은 오류',f.type,label(f.a),label(f.b),String(cm.value),String(f.distance),String(f.area),'','',''])
    }
  }
  send({action:'export',format,layers:format==='csv'||format==='xlsx'?[]:layers.value,log})
}
const reportNames={
  groupIssues:'그룹-대조-오류',groupChanges:'그룹-오류-전후',groupSelection:'그룹-선택-검토',
  groupParcels:'그룹-검토-필지',groupMissing:'그룹-도형없음',groupHistory:'그룹-수정-이력',selectedHistory:'그룹-선택-이력',
  comparisonExcel:'선택-그룹-비교',parcelExport:'구간-선택-필지',bandExcel:'거리-구간-비교',impactExcel:'영향권-필지',
  groupClip:'선택-그룹-교차-부분',groupFull:'선택-그룹-전체-필지'
}
function saveGroupFile(bytes:Uint8Array,report:GroupReport){
  if(typeof report==='string')return saveFile(bytes,report==='groupParcels'?'gpkg':'xlsx',false,undefined,report)
  const suffix=report.output==='historyParcels'?'필지.gpkg':'도형없음.xlsx'
  downloadFile(bytes,report.round+'차-'+report.state+'-'+suffix)
}
function saveFile(bytes:Uint8Array,format:Format,selection=false,overlayMode?:OverlayMode,reportType?:keyof typeof reportNames){
  const name=overlayMode==='intersection'?'교차영역':overlayMode&&overlayNames[overlayMode]
  const filename=reportType?reportNames[reportType]+'.'+format:name?name+'.gpkg':
    '경계검수-'+(selection?'선택객체':layers.value.some(l=>l.projectEdits)?'보정본':'검토본')+'.'+(format==='shp'?'zip':format)
  downloadFile(bytes,filename)
}
const pageSize=25
const available=computed(()=>props.local?Infinity:webLimit-[...new Set(layers.value.map(l=>l.source))].reduce((n,f)=>n+f.size,0))
const ready=computed(()=>layers.value.length>0&&cm.value>0&&cm.value<=50&&layers.value.every(l=>!!l.crs)&&(scope.value!=='between'||layers.value.length>1))
const findings=computed(()=>(report.value?.findings||[]).map((f,i)=>({...f,i})).filter(f=>filter.value<0||[f.a.layer,f.b.layer].includes(filter.value)))
const visible=computed(()=>findings.value.slice(page.value*pageSize,(page.value+1)*pageSize))
function label(i:Index){
  const layer=example.value?undefined:layers.value[i.layer]
  return (layer?.name||'예제')+' '+(layer?.records?.[i.row]??(i.row+1)+'번')
}
const layerCount=(i:number)=>report.value?.findings.filter(f=>f.a.layer===i||f.b.layer===i).length||0
let queued:File[]|undefined
let worker:Worker|undefined,deadline:number|undefined
let current:Feature[]=[]
let zoomToError=false
function draw(rows:Feature[],zoom?:Feature){
  current=rows
  emit('draw',rows,zoom)
}
function restore(){emit('draw',current)}
function clearResult(){
  pending=undefined
  initial.value=undefined
  report.value=undefined;preview.value=undefined;selected.value=-1;filter.value=-1;page.value=0;error.value=''
  stop()
  draw([])
}
function stop(){
  window.clearTimeout(deadline)
  worker?.terminate();worker=undefined;busy.value='';queued=undefined
}
function cancel(){
  clearResult()
  example.value=false
}
onBeforeUnmount(stop)
function overview(){
  if(!report.value)return
  selected.value=-1;preview.value=undefined
  if(example.value)draw(report.value.overview.map(g=>feature(shape(g))))
  else{draw([]);fitVisible()}
}
function focusIssue(index:number,zoom=true){
  if(index!==selected.value)note.value=''
  zoomToError=zoom
  send({action:'preview',index})
}
function changeFilter(){
  page.value=0
  if(visible.value.length)focusIssue(visible.value[0].i)
  else overview()
}
function receive({data}:MessageEvent<{saved?:(SavedGroups|undefined)[],book?:File,maps?:Feature[][],slot?:number,overlayMode?:OverlayMode,selection?:boolean,reportType?:keyof typeof reportNames,bytes?:Uint8Array,format?:Format,edits?:Edit[],layers?:Layer[],report?:Review,preview?:Preview,index?:number,error?:string,done?:number,total?:number}>){
  if(data.done!==undefined){busy.value=data.done+' / '+data.total+'개 면 검사 중';return}
  window.clearTimeout(deadline)
  busy.value=''
  if(data.bytes&&data.format){saveFile(data.bytes,data.format,data.selection,data.overlayMode,data.reportType);return}
  if(data.edits){apply(data.edits);return}
  if(data.error){pending=undefined;error.value=data.error;nextTick(()=>alert.value?.scrollIntoView({block:'nearest'}));return}
  if(data.slot!==undefined&&data.maps){
    stack.value.find(s=>s.index===data.slot)!.rows=markRaw(data.maps[0])
    fitVisible()
    if(queued){const files=queued;queued=undefined;add(files)}
    return
  }
  if(data.layers&&data.maps){
    const names=new Set(layers.value.map(l=>l.name))
    for(const l of data.layers){
      const base=l.name
      for(let i=2;names.has(l.name);i++)l.name=base+' ('+i+')'
      names.add(l.name)
    }
    // 파일을 뒤에 추가할 때 이미 계산된 영향권과 그 기준이 된 선택은 유지한다.
    resetSession(overlays.value.some(s=>s.mode==='buffer'||s.mode==='ring'))
    for(const [i,rows] of data.maps.entries()){
      const entry=makeSheet(layers.value.length+i,markRaw(rows),stack.value)
      const saved=data.saved?.[i]
      if(saved){
        entry.transparency=0
        entry.saved={stats:markRaw(saved),hidden:[],book:data.book}
        entry.palette=markRaw(saved.records.map(r=>groupColors[r.no-1]))
      }
      stack.value.push(entry)
    }
    layers.value=[...layers.value,...data.layers]
    cancel()
    fitVisible()
  }else if(data.report){
    report.value=data.report
    finishChange()
    if(initial.value===undefined)initial.value=data.report.findings.length
    nextTick(()=>results.value?.scrollIntoView({block:'start'}))
    if(data.report.findings.length)focusIssue(0,false)
    else overview()
  }else if(data.preview&&data.index!==undefined){
    const d=data.preview
    selected.value=data.index;preview.value=d
    const {a,b}=report.value!.findings[data.index]
    const rows=[feature(shape(d.reference),{status:'reference',sheet:b.layer}),feature(shape(d.before),{status:'before',sheet:a.layer}),feature(shape(d.after),{status:'after',sheet:a.layer})]
    draw(rows,zoomToError?feature(shape(d.focus)):undefined)
    if(zoomToError)nextTick(()=>detail.value?.scrollIntoView({block:'nearest'}))
    if(!zoomToError)nextTick(()=>results.value?.scrollIntoView({block:'start'}))
  }
}
function send(task:Task){
  if(busy.value)return
  error.value=''
  busy.value=task.action==='display'?'좌표 변환 중':(task.action==='export'||task.action==='impactExcel'||task.action==='bandExcel'||task.action==='comparisonExcel'||task.action==='groupPackage'||task.action==='parcelExport')?'결과 저장 중':task.action==='read'?'파일 읽는 중':task.action==='preview'?'보정 계산 중':'경계 검사 중'
  function failed(){cancel();error.value='검수 모듈을 열 수 없습니다. 새로고침 후 다시 시도하세요.'}
  try{
    if(!worker){
      worker=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
      worker.onmessage=receive
      worker.onerror=failed
    }
    if(!props.local)deadline=window.setTimeout(()=>{
      cancel()
      error.value='검수 작업이 60초를 넘겨 중단했습니다. 영역 또는 레이어를 나눠 다시 시도하세요.'
    },webBudget.timeout)
    worker.postMessage(task)
  }catch{failed()}
}
function add(list:FileList|File[]|null){
  drag.value=false
  if(!list?.length)return
  if(busy.value){
    if(busy.value==='좌표 변환 중'){
      queued=Array.from(list)
      if(picker.value)picker.value.value=''
    }
    return
  }
  const files=Array.from(list)
  if(picker.value)picker.value.value=''
  const used=layers.value.reduce((n,l)=>({features:n.features+l.faces.length,vertices:n.vertices+(l.vertices??0)}),{features:0,vertices:0})
  send({action:'read',files,used,remaining:maxLayers-layers.value.length,available:available.value})
}
function remove(i?:number){
  resetSession()
  stack.value=stack.value.filter(s=>i!==undefined&&s.index!==i)
  for(const s of stack.value)if(i!==undefined&&s.index>i)s.index--
  layers.value=layers.value.filter((_,j)=>i!==undefined&&j!==i)
  if(layers.value.length<2&&scope.value==='between')scope.value='all'
  cancel()
}
function changeCrs(index:number,e:Event){
  resetSession()
  const crs=(e.target as HTMLSelectElement).value
  layers.value=layers.value.map((l,i)=>i===index?{...l,crs}:l)
  cancel()
  const sheet=stack.value.find(s=>s.index===index)!
  sheet.saved=undefined
  sheet.palette=undefined
  sheet.rows=markRaw([])
  send({action:'display',layer:layers.value[index],index})
}
function runInspection(input:Layer[]){
  send({action:'inspect',local:props.local,layers:input,scope:example.value?'all':scope.value,sync:sync.value,
    tolerance:example.value?0.05:cm.value/100,anchor:example.value?-1:anchor.value})
}
function inspect(){
  closeTable()
  const first=initial.value
  clearResult()
  if(history.value.length&&!example.value)initial.value=first
  const square=(a:number,b:number)=>({type:'Polygon' as const,coordinates:[[[a,599970],[b,599970],[b,600030],[a,600030],[a,599970]]]})
  const sample={name:'예제',crs:'5186',source:{size:0},faces:[square(199951,200000),square(200000.03,200049)]}
  runInspection(example.value?[sample]:layers.value)
}
function demo(){if(projectBusy.value)return;overlays.value=[];example.value=true;inspect()}
// 면 번호가 있는 원본 행만 지도 좌표와 연결한다. 빈 도형 뒤에서도 속성 행이 밀리지 않는다.
const joinSources=computed(()=>layers.value.map((l,i)=>{
  const mapRows=stack.value.find(s=>s.index===i)?.rows
  const features:Feature[]=[]
  if(mapRows?.length)for(const row of l.rows||[]){
    if(row.face===undefined)continue
    const values={...row.values}
    if(row.fid!==undefined&&!Object.hasOwn(values,'fid'))values.fid=row.fid
    features.push(feature(mapRows[row.face].geometry,values))
  }
  return {name:l.name,features}
}))
defineExpose({demo,restore,display,pickFace,joinSources})
</script>
<template>
  <section class="snap" :inert="projectBusy" aria-label="국소 스냅 검수">
    <div class="heading"><h1>국소 스냅 검수</h1><span class="counter" aria-label="레이어 수">{{layers.length}} / {{maxLayers}}</span></div>
    <button class="drop" :class="{drag}" :disabled="!!busy" @click="picker?.click()" @dragover.prevent="drag=true" @dragleave="drag=false" @drop.prevent="add($event.dataTransfer?.files||null)">
      <FileUp/><strong>레이어 추가</strong><span>GeoJSON, SHP, ZIP, GeoPackage</span>
    </button>
    <input hidden ref="picker" type="file" aria-label="경계 파일" multiple accept=".json,.geojson,.shp,.shx,.dbf,.prj,.qpj,.cpg,.sbn,.sbx,.qix,.xml,.zip,.gpkg,.xlsx" @change="add(picker?.files||null)">
    <p v-if="!layers.length&&!example" class="help">면 레이어를 최대 8개까지 선택하거나 끌어 놓으세요. .shp와 같은 이름의 .prj를 함께 선택하면 좌표계를 읽습니다.</p>
    <p v-if="!layers.length&&!example" class="help">저장한 그룹 GeoPackage를 열면 통계를 복원합니다. 비교 엑셀(.xlsx)도 함께 선택할 수 있습니다.</p>
    <p v-if="!layers.length&&!example" class="help">검수를 이어가려면 원본 경계를 먼저 열고 프로젝트 파일(.gwp.json)을 선택하세요.</p>
    <p class="help">파일은 브라우저에서만 처리합니다.{{local?'':' 압축 해제 후 합계 20MB, 면 2만 건, 정점 40만 개까지 지원합니다.'}}</p>
    <p ref="alert" role="alert" v-if="error">{{error}}</p>
    <div v-if="example" class="demo-note">
      경계 검수 예제 · 2개 면
      <button class="back-to-layers" :disabled="!!busy" @click="cancel">내 레이어로 돌아가기</button>
    </div>
    <template v-else-if="layers.length">
      <SnapProject :layers="layers" :stack="stack" :selections="selections" :scope="scope" :cm="cm" :sync="sync" :anchor="anchor"
        :busy="!!busy||analysisBusy||stack.some(s=>s.saved?.book||groupWork.has(s))" @working="projectBusy=$event" @restore="restoreProject"/>
      <div class="heading">
        <h2>검사 레이어</h2>
        <button class="link" :disabled="!!busy" @click="remove()">전체 삭제</button>
      </div>
      <Teleport defer to="article">
        <SnapTable v-if="active&&sheet" :inert="projectBusy" :key="table" :jump="jump" :layer="layers[table]" :selected="chosen" :busy="busy" :error="error"
          :projected="!!sheet.rows.length" :available="sheet.shown&&sheet.transparency<100&&!!sheet.rows.length" @close="closeTable" @select="ids=>chosen=ids" @zoom="zoomChosen" @save="saveChosen"/>
      </Teleport>
      <div class="layer-list">
        <div class="layer" v-for="(s,pos) in stack" :key="projectEpoch+'-'+layers[s.index].name"
          @dragover.prevent @drop.prevent="move(moving,pos)" :class="{moving:moving===pos}">
          <div class="layer-title">
            <span draggable="true" @dragstart="moving=pos" @dragend="moving=-1" title="끌어서 순서 변경"><GripVertical/></span>
            <button :aria-label="layers[s.index].name+' 표시'" :aria-pressed="s.shown" title="지도 표시 전환" @click="s.shown=!s.shown"><Eye v-if="s.shown"/><EyeOff v-else/></button>
            <i v-if="!s.saved" :style="{backgroundColor:s.color}"></i>
            <strong :title="layers[s.index].name">{{layers[s.index].name}}</strong>
            <span v-if="anchor===s.index" class="anchor">기준</span>
            <button :aria-label="layers[s.index].name+' 삭제'" title="목록에서 삭제" :disabled="!!busy" @click="remove(s.index)"><X/></button>
          </div>
          <div class="layer-tools">
            <button :aria-label="layers[s.index].name+' 위로'" title="위로" :disabled="!pos" @click="move(pos,pos-1)"><ArrowUp/></button>
            <button :aria-label="layers[s.index].name+' 아래로'" title="아래로" :disabled="pos===stack.length-1" @click="move(pos,pos+1)"><ArrowDown/></button>
            <button :aria-label="layers[s.index].name+' 범위로 확대'" title="레이어 범위로 확대" :disabled="!s.rows.length" @click="locate(s)"><ScanSearch/></button>
            <button :aria-label="layers[s.index].name+' 속성표'" :aria-pressed="table===s.index" title="속성표 열기" @click="openTable(s)"><Table2/></button>
            <select :aria-label="layers[s.index].name+' 좌표계'" :value="layers[s.index].crs" @change="changeCrs(s.index,$event)" :disabled="!!busy">
              <option value="" disabled>좌표계 선택</option>
              <option v-if="layers[s.index].wkt" value="wkt">파일 좌표계</option>
              <option v-for="code in codes" :value="code">EPSG:{{code}}</option>
            </select>
          </div>
          <label class="opacity">투명도<input type="range" min="0" max="100" v-model.number="s.transparency" :aria-label="layers[s.index].name+' 투명도'"><span>{{s.transparency}}%</span>
            <small>{{layers[s.index].faces.length.toLocaleString()}}개 면</small>
          </label>
          <span v-if="layers[s.index].crs&&!s.rows.length&&!busy">지도에 표시할 수 없습니다. 좌표계를 확인하세요.</span>
        </div>
      </div>
      <template v-for="s in stack" :key="projectEpoch+'-'+layers[s.index].name">
        <SavedGroupsPanel v-if="s.saved" v-model="s.saved.hidden" v-model:review="s.saved.review" :layer="layers[s.index]"
          :saved="s.saved.stats" :book="s.saved.book" :visible="s.shown&&s.transparency<100"
          :highlighted="highlight?.index===s.index" @highlight="faces=>highlightFaces(s,faces)"
          @consumed="s.saved.book=undefined" @zoom="locate(s)" @jump="face=>reviewFace(s,face)"
          @working="value=>value?groupWork.add(s):groupWork.delete(s)" @download="saveGroupFile"/>
      </template>
      <p class="help">위쪽 레이어를 앞에 그립니다. 숨긴 면도 검사와 전체 저장에 포함됩니다.</p>
      <p class="help" v-if="layers.some(l=>!l.crs)">좌표계 정보가 없는 레이어의 좌표계 코드를 선택하세요.</p>
      <SnapIntersection :key="projectEpoch" @working="analysisBusy=$event" v-if="layers.length" v-model="overlays" :layers="layers" :stack="stack"
        :selections="selections" :busy="!!busy" @fit="locate" @extent="rows=>{highlight=undefined;emit('fit',rows,true)}" @table="openTable" @close-table="closeTable"
        @report="send" @save="(layer,overlayMode)=>send({action:'export',format:'gpkg',overlayMode,layers:[layer],log:[]})"/>
      <label>검사 범위<select v-model="scope" @change="clearResult" :disabled="!!busy">
        <option value="all">전체 면 비교</option>
        <option value="within">레이어별로 따로</option>
        <option value="between" :disabled="layers.length<2">서로 다른 레이어끼리</option>
      </select></label>
    </template>
    <template v-if="!example&&layers.length">
      <label v-if="layers.length>1">기준 레이어
        <select v-model="anchor" :disabled="!!busy||sync" @change="clearResult">
          <option :value="-1">비교 쌍의 뒤쪽 면</option>
          <option v-for="(l,i) in layers" :key="l.name" :value="i">{{i+1}} · {{l.name}}</option>
        </select>
      </label>
      <label>보정 허용오차 (cm)
        <input type="number" min="0.001" step="any" max="50" v-model.number="cm" :disabled="!!busy" @input="clearResult">
      </label>
      <div class="snap-options" role="group" aria-label="허용오차 선택">
        <button v-for="n in [1,3,5,10]" :key="n" :disabled="!!busy" :aria-pressed="cm===n" @click="cm=n;clearResult()">{{n}} cm</button>
      </div>
      <p class="help" v-if="!(cm>0&&cm<=50)">0cm 초과 50cm 이하로 입력하세요.</p>
      <p v-for="l in layers.filter(x=>x.warning||x.xyOnly===false)" :key="l.name" class="help">{{l.name}} · {{l.warning}} {{l.xyOnly===false?'Z·M 좌표는 미리보기만 지원합니다.':''}}</p>
    </template>
    <label>보정 방식<select v-model="sync" @change="anchor=-1;clearResult()" :disabled="!!busy">
      <option :value="false">기준선 고정 스냅</option><option :value="true">공유 경계 동기화</option>
    </select></label>
    <div class="heading" v-if="busy"><span role="status">{{busy}}</span><button @click="cancel">취소</button></div>
    <button v-else class="primary" :disabled="!example&&!ready" @click="inspect"><ScanLine/>{{report?'다시 검사':'검사 시작'}}</button>
    <p v-if="sync&&!example" class="help">동기화는 두 면을 모두 바꿀 수 있습니다. 기준 레이어를 고정하려면 기준선 고정 스냅을 선택하세요.</p>
    <p class="help" v-if="!report">0.5m 이내의 이웃 면을 찾고 {{example?5:cm}}cm 이내의 정점 보정을 미리 봅니다. 원본 파일은 유지됩니다.</p>
    <section ref="results" v-if="report" class="review" aria-label="검수 결과">
      <div class="heading"><h2 aria-live="polite">{{report.count}}개 면 검사 완료</h2><button class="link" :disabled="!!busy" @click="overview"><LocateFixed/>전체 보기</button></div>
      <p class="help">{{report.pairs}}쌍 비교 · 오류 {{report.findings.length}}건</p>
      <div v-if="!example" class="snap-output">
        <div class="heading">
          <span aria-live="polite">처음 {{initial}}건 · 현재 {{report.findings.length}}건</span>
          <button v-if="history.length" class="link" :disabled="!!busy" @click="apply(history[history.length-1],true)">실행 취소</button>
        </div>
        <p class="help">적용 {{history.length}}회 · 원본을 유지하고 새 파일로 저장합니다.</p>
        <div class="snap-options">
          <button :disabled="!!busy" @click="download('gpkg')">GeoPackage 저장</button>
          <button :disabled="!!busy" @click="download('shp')">SHP 압축 저장</button>
          <button :disabled="!!busy" @click="download('csv')">CSV 보고서</button>
          <button :disabled="!!busy" @click="download('xlsx')">Excel 보고서</button>
        </div>
        <small v-if="actions.length" role="status">최근 기록 · {{actions[actions.length-1][0]}} {{actions[actions.length-1][9]}}</small>
      </div>
      <p v-if="!report.pairs">비교할 이웃 면이 없습니다.</p>
      <p v-else-if="!report.findings.length">발견된 오류가 없습니다.</p>
      <template v-if="report.findings.length">
        <select v-if="!example&&layers.length>1" v-model="filter" aria-label="결과 레이어" :disabled="!!busy" @change="changeFilter">
          <option :value="-1">모든 레이어 ({{report.findings.length}})</option>
          <option v-for="(l,i) in layers" :value="i">{{l.name}} ({{layerCount(i)}})</option>
        </select>
        <p v-if="!findings.length">이 레이어에 해당하는 오류가 없습니다.</p>
        <div class="issue-list">
          <button class="issue" v-for="f in visible" :key="f.i" :aria-pressed="selected===f.i" :disabled="!!busy" @click="focusIssue(f.i)">
            <TriangleAlert/><span>{{f.type}} {{f.type==='중첩'?f.area.toFixed(2)+' m²':f.type==='틈새'?f.distance.toFixed(3)+' m':''}}
              <small>{{label(f.a)}} / {{label(f.b)}}</small></span><ChevronRight/>
          </button>
        </div>
        <div v-if="findings.length>pageSize" class="heading">
          <button :disabled="!page" @click="page--">이전</button>{{page+1}} / {{Math.ceil(findings.length/pageSize)}}
          <button :disabled="(page+1)*pageSize>=findings.length" @click="page++">다음</button>
        </div>
        <template v-if="preview">
          <h2 ref="detail">선택한 경계 미리보기</h2>
          <p class="help">대상 {{label(report.findings[selected].a)}}<br>기준 {{label(report.findings[selected].b)}}</p>
          <dl><dt>보정 전</dt><dd>{{preview.beforeArea.toFixed(2)}} m²</dd><dt>보정 후</dt><dd>{{preview.afterArea.toFixed(2)}} m²</dd>
          <dt>정점 증감</dt><dd>{{preview.vertexDiff}}</dd><dt>경계 일치율</dt><dd>{{preview.matchPercent.toFixed(2)}}%</dd></dl>
          <p class="help">빨강은 보정 전, 초록은 보정 후 경계입니다.</p>
          <button class="compare-action" @click="comparing=true" :disabled="!!busy">보정 전후 비교</button>
          <SnapCompare v-if="comparing" :preview="preview" @close="comparing=false"/>
          <template v-if="!example">
            <label>검토 사유<input v-model="note" maxlength="180" :disabled="!!busy" placeholder="예외 처리 시 필수"></label>
            <div class="snap-options">
              <button :disabled="!!busy" @click="mark('보류')">보류</button>
              <button :disabled="!!busy" @click="mark('예외')">예외</button>
            </div>
            <button class="primary" :disabled="!canApply" @click="send({action:'apply',index:selected})">이 경계 보정</button>
            <p class="help" v-if="history.length>=50">50회까지 적용할 수 있습니다. 저장 후 다시 열어 주세요.</p>
            <p class="help" v-else-if="!preview.changed">이 쌍에는 허용오차 안에서 적용할 수 있는 변경이 없습니다.</p>
            <p class="help" v-else>{{sync?'양쪽 면을 조정합니다.':'대상 면만 조정합니다.'}} 적용 후 전체를 재검사합니다.</p>
          </template>
          <button v-if="!offline" @click="emit('save',{sync,issues:report.findings.length,afterArea:preview.afterArea})"><Check/>검수 기록 저장</button>
        </template>
      </template>
    </section>
  </section>
</template>

<style scoped src="../../design/components/snap/SnapPanel.css"></style>
