<script setup lang="ts">
import {computed,inject,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import {ArrowLeft,MapPin,Undo2,Download} from 'lucide-vue-next'
import type {XY} from '../../core/geo'
import {tabs,interpret,type Tab,type Action} from './ask'
import {available,localIntent} from './localIntent'
import {changeNames,waterChange,firstContact,reasonText} from './water'
import {cell,center,labels,visibilityNote} from './sight'
import {changes} from './lots'
import {rooftops,design} from './blocks'
import {draw,paint,section,blockLabel} from './map'
import {num,time,type Study} from './calculate'
import {localPoint,polygons,localServer,defaults,loadSite,type Location,type Settings,type Kind} from './siteSource'
import {siteInputs} from './inputs'
import {validLot} from './validate'
import {bundle,discrepancy,restore,credits,caveat,comparison} from './report'

const props=defineProps<{at:XY,initial:Tab|Action}>()
const emit=defineEmits<{back:[]}>()
const services=inject(siteInputs)
const localAI=services?.localAI??ref(false)
const heading=ref<HTMLElement>(),canvas=ref<HTMLCanvasElement>()
const site=shallowRef<Location>(),s=ref<Settings>(),study=shallowRef<Study>()
const tab=ref<Tab>(typeof props.initial==='string'?props.initial:props.initial.tab),active=ref(1),frame=ref(0),kind=ref<Kind>('terrain')
const selected=ref(0),cursor=ref(0),tool=ref('관찰점'),line=ref<XY[]>([])
const loading=ref(false),busy=ref(false),error=ref(''),info=ref(''),question=ref(''),waiting=ref(false)
const spatial=ref(false),report=ref(''),saving=ref(false),layer=ref(0),row=ref(1),roadRow=ref(1)
const layers=computed(()=>services?.layers()??[])
const paths=computed(()=>services?.routes().filter(f=>f.geometry?.type==='LineString')??[])
const current=computed(()=>active.value?study.value?.b:study.value?.a)
const near=computed(()=>site.value?.grid.d===4)
const editing=computed(()=>!['관찰점','목표점','수심 확인'].includes(tool.value))
const waterTab=computed(()=>tab.value==='강우'||tab.value==='경로')
const difference=ref(false)
const rainDiff=computed(()=>{
  const r=study.value,t=frame.value,a=r?.a.water,b=r?.b.water
  if(!a||!b||!waterTab.value)return
  const left=a.frames[t].depth,right=b.frames[t].depth
  return {...waterChange(left,right,a.blocked,b.blocked),left,right}
})
const mapData=computed(()=>difference.value&&tab.value==='강우'&&rainDiff.value?
  {values:rainDiff.value.values,colors:['#f4f5f6','#ab3926','#16745f','#164c8d','#697180'],names:changeNames}:
  study.value&&paint(tab.value,study.value,active.value,frame.value))
const routes=computed(()=>{
  const road=current.value?.road
  return road?.[frame.value]?.perRoad.map((part,k)=>({...part,first:firstContact(road.map(r=>r.perRoad[k]))}))
})
const result=computed(()=>study.value?comparison(study.value,frame.value):[])
const profile=computed(()=>current.value&&section(current.value.line.samples))
const owner=computed(()=>site.value&&rooftops(site.value.grid,site.value.blocks).owner)
const name=computed(()=>active.value?'B':'A')
const caption=computed(()=>{
  const g=site.value?.grid
  if(!g||!site.value)return ''
  const i=cursor.value,d=mapData.value
  return [Math.floor(i/g.n)+1+'행 '+(i%g.n+1)+'열',Number.isFinite(g.z[i])?num(g.z[i])+' m':'표고 없음',
    blockLabel(i,site.value,current.value?.g.owner??owner.value),d?.names[d.values[i]]].filter(Boolean).join(' · ')
})
let request:AbortController|undefined,worker:Worker|undefined,epoch=0,saveId=0
function invalidate(){
  epoch++;saveId++
  worker?.terminate();worker=undefined;busy.value=false;waiting.value=false;saving.value=false
  study.value=undefined;error.value='';report.value='';info.value='조건 변경 · 다시 계산하세요.'
}
watch(s,invalidate,{deep:true,flush:'sync'})
watch([tool,active],()=>{line.value=[];error.value=''})
watch([spatial,frame],()=>{saveId++;report.value='';saving.value=false},{flush:'sync'})
watchEffect(()=>{
  if(canvas.value&&site.value&&s.value)draw(canvas.value,{site:site.value,s:s.value,index:active.value,
    data:mapData.value,line:line.value,cursor:cursor.value,selected:selected.value,study:study.value,tab:tab.value,frame:frame.value})
},{flush:'post'})
function problem(e:unknown){error.value=e instanceof Error?e.message:'입력과 자료를 확인하세요.'}
async function reload(initial?:Action|Event){
  request?.abort()
  const now=request=new AbortController()
  invalidate();loading.value=true;site.value=undefined;line.value=[];s.value=undefined
  question.value='';spatial.value=false;tool.value='관찰점';selected.value=0
  try{
    const loc=await loadSite(props.at,kind.value,now.signal)
    if(now.signal.aborted)return
    site.value=loc;s.value=defaults(loc.grid);cursor.value=s.value.from
    if(initial&&'tab' in initial){
      if(initial.rain!==undefined)s.value.rain=initial.rain
      if(initial.minute!==undefined)s.value.minute=initial.minute
      if(initial.radius!==undefined)s.value.radius=initial.radius
    }
    info.value='지도에서 관찰점과 목표점을 지정하세요.'
  }catch(e){if(!now.signal.aborted)problem(e)}
  finally{if(!now.signal.aborted)loading.value=false}
}
onMounted(()=>{heading.value?.focus();void reload(typeof props.initial==='object'?props.initial:undefined)})
onBeforeUnmount(()=>{request?.abort();invalidate()})
function run(at?:number,original?:Uint8Array){
  if(!site.value||!s.value||line.value.length){error.value='먼저 그리기를 완료하거나 취소하세요.';return}
  invalidate()
  const id=epoch
  frame.value=site.value.grid.d===4?at??s.value.duration/2:0
  busy.value=true;info.value=''
  const fail=(message:string)=>{if(epoch===id){invalidate();error.value=message}}
  try{
    const task=worker=new Worker(new URL('./analysis.worker.ts',import.meta.url),{type:'module'})
    task.onmessage=({data})=>{
      if(epoch!==id)return
      if(!data.result){fail(data.error);return}
      task.terminate();worker=undefined;study.value=data.result;busy.value=false
      if(original)void exportStudy(original)
    }
    task.onerror=()=>fail('분석을 실행할 수 없습니다. 화면을 다시 열어 주세요.')
    task.onmessageerror=()=>fail('계산 결과를 읽지 못했습니다.')
    task.postMessage({site:site.value,settings:JSON.parse(JSON.stringify(s.value))})
  }catch{fail('분석을 시작하지 못했습니다.')}
}
function pick(i:number){
  if(!s.value||!site.value||i<0)return
  cursor.value=i;error.value=''
  if(tool.value==='수심 확인')return
  if(tool.value==='관찰점')s.value.from=i
  else if(tool.value==='목표점')s.value.to=i
  else if(line.value.length>=32)error.value='꼭짓점은 최대 32개입니다.'
  else{
    if(!line.value.length)invalidate()
    line.value.push(center(site.value.grid,i))
    info.value=tool.value+' · '+line.value.length+'개 점 선택'
  }
}
function click(e:MouseEvent){
  const rect=canvas.value!.getBoundingClientRect(),g=site.value!.grid
  pick(cell(g,((e.clientX-rect.left)/rect.width-.5)*g.n*g.d,((e.clientY-rect.top)/rect.height-.5)*g.n*g.d))
}
function key(e:KeyboardEvent){
  const g=site.value!.grid
  if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(cursor.value);return}
  const move:Record<string,XY>={ArrowUp:[0,-1],ArrowRight:[1,0],ArrowDown:[0,1],ArrowLeft:[-1,0]}
  const by=move[e.key]
  if(!by)return
  e.preventDefault()
  const [x,y]=center(g,cursor.value),i=cell(g,x+by[0]*g.d,y+by[1]*g.d)
  if(i>=0)cursor.value=i
}
function addLot(p:XY[][][]){
  const lots=s.value!.lots
  if(lots.length>=12)throw Error('필지는 최대 12개까지 비교합니다.')
  validLot(site.value!.grid,p)
  if(lots.some(l=>JSON.stringify(l.polygons)===JSON.stringify(p)))throw Error('이미 추가한 필지입니다.')
  selected.value=lots.length
  lots.push({id:'필지 '+(lots.length+1),polygons:p})
}
function addPath(p:XY[]){
  if(s.value!.roads.length>=12||p.length<2||p.length>1000||!p.some(([x,y])=>x!==p[0][0]||y!==p[0][1]))
    throw Error('경로는 서로 다른 두 점 이상, 최대 12개입니다.')
  s.value!.roads.push({line:p,ground:false})
}
function finish(){
  const pts=line.value
  if(!s.value||!site.value)return
  try{
    if(tool.value==='가상 건물'){
      const p=s.value.plan[active.value]
      design(rooftops(site.value.grid,site.value.blocks),pts,p.height)
      p.line=pts;remembered.value=true
    }else if(tool.value==='검토 필지'){
      if(pts.length<3)throw Error('세 점 이상을 찍으세요.')
      addLot([[pts.at(-1)!.every((n,k)=>n===pts[0][k])?pts:[...pts,pts[0]]]])
    }else addPath(pts)
    line.value=[];info.value=tool.value+' 추가 · 두 안을 계산하세요.'
  }catch(e){problem(e)}
}
function useFeature(road=false){
  try{
    if(road){
      const l=paths.value[roadRow.value-1]?.geometry
      if(l?.type!=='LineString'||l.coordinates.length>1000)throw Error('1,000개 점 이내의 경로를 선택하세요.')
      addPath(l.coordinates.map(p=>localPoint(props.at,p)))
    }else{
      const f=layers.value[layer.value]?.features[row.value-1]?.geometry
      if(f?.type!=='Polygon'&&f?.type!=='MultiPolygon')throw Error('해당 행의 면 도형을 확인하세요.')
      addLot(polygons(props.at,f))
    }
  }catch(e){problem(e)}
}
const remembered=ref(true),suggestion=ref<Tab>()
watch([question,active,s],()=>{suggestion.value=undefined},{deep:true})
async function ask(){
  const n=active.value,p=s.value!.plan[n],id=epoch,input=question.value
  waiting.value=true;error.value=''
  try{
    const model=available&&localAI.value?localIntent:services?.model()
    const a=await interpret(input,p.height,remembered.value&&!!p.line.length,model,name.value)
    if(id!==epoch||active.value!==n||input!==question.value)return
    if(a.rain!==undefined&&(a.rain>200||!near.value)||a.radius!==undefined&&!(a.radius>0&&a.radius<=2000))
      throw Error('강우는 근거리에서 0~200 mm/h, 반경은 0 초과 2,000 m 이내입니다.')
    if(a.suggested){
      suggestion.value=a.tab;info.value='기기 AI가 제안한 도구를 확인하세요.'
      return
    }
    if(a.height!==undefined)p.height=a.height
    if(a.rain!==undefined)s.value!.rain=a.rain
    if(a.minute!==undefined)s.value!.minute=a.minute
    if(a.radius!==undefined)s.value!.radius=a.radius
    tab.value=a.tab
    question.value='';info.value=name.value+'안 · '+a.tab+' 선택. 입력값을 확인하고 두 안을 계산하세요.'
  }catch(e){if(id===epoch)problem(e)}
  finally{waiting.value=false}
}
function newQuestion(){
  if(waiting.value)return
  localAI.value=false;remembered.value=false;question.value='';error.value='';info.value='수정할 안을 다시 선택하세요.'
  services?.close()
}
async function exportStudy(original?:Uint8Array){
  if(!s.value||!site.value||!study.value)return
  const id=++saveId
  report.value='';saving.value=true;error.value=''
  try{
    const input=JSON.parse(JSON.stringify(s.value)),loc=site.value,r=study.value,t=frame.value
    let sql
    if(spatial.value){
      const {default:init}=await import('sql.js')
      const {default:wasm}=await import('sql.js/dist/sql-wasm.wasm?url')
      sql=await init({locateFile:()=>wasm})
    }
    const legacy=!!(original&&sql&&restore(original,loc).legacy)
    const bytes=await bundle(loc,input,r,t,sql,legacy)
    if(id!==saveId)return
    if(original){
      const missing=discrepancy(bytes,original)
      report.value=missing?'자료 불일치 · 대조 실패 '+missing:'자료 일치 · 조건과 결과 파일을 다시 생성해 대조했습니다.'
      return
    }
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/zip'}))
    link.download='부지검토-'+s.value.date+'.zip';link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    report.value='ZIP에 인쇄용 HTML과 엑셀을 저장했습니다.'
  }catch(e){
    if(id===saveId)error.value=original?'자료 불일치 · 검토 조건과 ZIP 형식을 확인하세요.':
      e instanceof Error&&/4 MB|경로를 나눠/.test(e.message)?e.message:'검토서 생성에 실패했습니다. 입력 자료와 보안 연결을 확인하세요.'
  }
  finally{if(id===saveId)saving.value=false}
}
async function openFile(e:Event,replay=false){
  const field=e.target as HTMLInputElement,f=field.files?.[0]
  field.value=''
  if(!f||!site.value)return
  report.value='';error.value=''
  const id=++saveId
  try{
    if(!f.size||f.size>4000000)throw Error()
    const bytes=new Uint8Array(await f.arrayBuffer())
    if(id!==saveId)return
    if(!replay){await exportStudy(bytes);return}
    const v=restore(bytes,site.value)
    s.value=v.settings;line.value=[];selected.value=0;cursor.value=s.value.from;spatial.value=true
    await nextTick()
    run(v.frame,bytes)
  }catch{error.value='자료 불일치 · 위치와 자료 버전이 같은 4 MB 이내의 검토 ZIP을 선택하세요.'}
}
</script>
<template>
  <section class="site" aria-label="부지 비교 분석">
    <div class="sheet">
      <div class="toolbar">
        <button @click="emit('back')"><ArrowLeft/>위치 다시 선택</button>
        <h2 tabindex="-1" ref="heading">부지 비교 분석</h2>
        <label>분석 자료
          <select v-model="kind" @change="reload">
            <option value="terrain">지형만 (320 m)</option>
            <option value="wide">광역 지형 (1.83 km)</option>
            <option value="public">전국 공개 건물 (320 m)</option>
            <option v-if="localServer" value="seoul">서울 통합건물 (로컬)</option>
          </select>
        </label>
      </div>
      <p class="sub"><MapPin/>{{at[0].toFixed(5)}}° E, {{at[1].toFixed(5)}}° N. 위치나 자료를 바꾸면 배치와 계산이 초기화됩니다.</p>
      <p v-if="loading" role="status">분석 자료를 불러옵니다.</p>
      <p v-if="!site&&error" role="alert">{{error}} <button @click="reload">다시 시도</button></p>
      <template v-if="site&&s">
        <div class="source"><strong>{{site.source}}</strong><span>표고 구축 {{site.built}} ({{site.grid.d}} m 격자)</span>
          <span v-if="site.blocks.length">건물 {{site.blocks.length}}개 중 높이 미확인 {{site.blocks.filter(b=>!b.height||b.heightSource==='assumed').length}}개</span>
          <span v-else>기존 건물 미반영</span>
        </div>
        <div class="tools topics" role="group" aria-label="분석 보기">
          <button v-for="t in tabs" :key="t" :aria-pressed="tab===t" @click="tab=t">{{t}}</button>
        </div>
        <div class="columns">
          <div class="plot">
            <div class="toolbar">
              <label>지도에서 선택
                <select v-model="tool" aria-label="지도에서 선택">
                  <option>관찰점</option><option>목표점</option><option v-if="near">가상 건물</option>
                  <option v-if="near">수심 확인</option><option>검토 필지</option><option v-if="near">경로</option>
                </select>
              </label>
              <div class="site-toggle" role="group" aria-label="지도와 수정할 안">
                <button v-for="(p,i) in s.plan" :key="i" :aria-pressed="active===i" @click="active=i;remembered=true">{{i?'B':'A'}}안</button>
              </div>
            </div>
            <p id="map-hint" class="sub">북쪽이 위입니다. 누르거나 방향키로 이동 후 Enter로 {{tool}}을 선택하세요.</p>
            <canvas ref="canvas" class="site-map" width="800" height="800" role="application" tabindex="0" aria-label="부지 분석 지도" aria-describedby="map-hint readout" @click="click" @keydown="key"></canvas>
            <div class="site-key" v-if="mapData">
              <span v-for="(n,i) in mapData.names" :key="n"><svg width="14" height="14" aria-hidden="true"><rect width="14" height="14" :fill="mapData.colors[i]"/></svg>{{n}}</span>
            </div>
            <p class="sub" v-else>{{waterTab&&!near?'강우와 경로 분석은 320 m 자료를 선택하세요.':'어두울수록 높은 지형입니다. 계산 후 주제별 분포가 표시됩니다.'}}</p>
            <p v-if="near&&!study">4 m는 표시와 계산에 쓰는 칸 크기입니다. 원래 표고 간격은 약 30 m입니다.</p>
            <p id="readout" aria-live="polite">{{caption}}</p>
            <div v-if="editing" class="tools">
              <button :disabled="!line.length" @click="line.pop()"><Undo2/>한 점 취소</button>
              <button :disabled="!line.length" @click="line=[]">그리기 취소</button>
              <button :disabled="!line.length" @click="finish">그리기 완료</button>
            </div>
            <p v-if="tool==='가상 건물'">현재 {{name}}안에 한 동을 배치합니다. 새 외곽으로 교체하려면 다시 그리세요.</p>
            <p v-if="tab==='경로'">경로 선은 빨강이 침수 겹침, 초록이 기준 미만, 보라가 보류입니다. 교량·터널은 지상 확인을 해제하세요.</p>
            <template v-if="current&&study">
              <h3>{{name}}안 · {{tab==='비교'?'A → B 조망 변화':tab}}</h3>
              <template v-if="tab==='조망'&&profile">
                <p role="status">{{visibilityNote(current.visibility.area)}}</p>
                <p>관찰점 → 목표점 {{num(current.line.distance)}} m · <b>{{labels[current.line.state]}}</b></p>
                <p v-if="current.line.hit>=0">첫 차폐는 {{current.line.hit+1}}번 칸입니다. {{blockLabel(current.line.hit,site,current.g.owner)}}</p>
                <svg class="profile" viewBox="0 0 400 120" role="img" aria-label="지면·지붕과 관찰자 시선 단면">
                  <path :d="profile.tops" stroke="#314575" stroke-width="5" fill="none"/>
                  <path :d="profile.ground" stroke="#18754c" stroke-width="3" fill="none"/>
                  <path :d="profile.ray" stroke="#bb3517" stroke-dasharray="8 3" stroke-width="2" fill="none"/>
                </svg>
                <p>초록은 지형, 남색은 표면, 붉은 점선은 시선입니다. {{num(profile.min)}}~{{num(profile.max)}} m</p>
                <p>지형만 보임 {{num(study.terrain[1])}} ㎡ · {{name}}안 보임 {{num(current.visibility.area[1])}} ㎡</p>
              </template>
              <template v-if="tab==='그림자'||tab==='일조'">
                <p>{{time(s.minute)}} KST 기준 태양 고도 {{num(study.pos.alt)}}°, 방위각 {{num(study.pos.az)}}°</p>
                <p>{{study.pos.alt>0?'그늘 '+num(current.shadow)+' ㎡ · 미확인 '+num(current.unknown)+' ㎡':'해가 지평선 아래에 있어 그늘 면적을 산출하지 않습니다.'}}</p>
                <p>목표점 누적 일조 · {{s.interval}}분 간격 {{current.day.unknown?'보류':current.day.total+'분'}} / {{2*s.interval}}분 간격 {{current.coarse.unknown?'보류':current.coarse.total+'분'}}</p>
                <div class="site-scroll" tabindex="0">
                  <table><caption>{{s.lots.length?'필지 1의 범위 안':'전체 격자'}} · 일조 가능 시간대, ㎡</caption>
                    <thead><tr><th>시작</th><th>A 그늘</th><th>B 그늘</th><th>{{name}} 제외</th></tr></thead>
                    <tbody><tr v-for="(v,i) in current.day.rows" :key="v.minute"><td>{{time(v.minute)}}</td><td>{{num(study.a.day.rows[i].shadow)}}</td><td>{{num(study.b.day.rows[i].shadow)}}</td><td>{{num(v.gap)}}</td></tr></tbody>
                  </table>
                </div>
              </template>
              <template v-if="waterTab&&current.water">
                <label>비가 시작된 후 {{frame*2}}분
                  <input type="range" min="0" :max="current.water.frames.length-1" v-model.number="frame">
                </label>
                <p>강수 {{num(current.water.input)}}, 배수 {{num(current.water.removed)}}, 침투 {{num(current.water.infiltration)}}, 유출 {{num(current.water.outflow)}}, 잔류 {{num(current.water.retained)}} ㎥</p>
                <p>종료 물수지 오차 {{num(current.water.residual)}} ㎥ · 침수 기준 수심 1 cm 이상</p>
                <template v-if="rainDiff&&tab==='강우'">
                  <label class="check"><input type="checkbox" v-model="difference">두 안의 침수 변화 지도</label>
                  <p>같은 강우·배수 조건의 공통 지표를 비교합니다. 건물 자리와 결측은 제외합니다.</p>
                  <p class="areas"><span v-for="(n,i) in changeNames" :key="n">{{n}} {{num(rainDiff.areas[i])}} ㎡</span></p>
                  <button :aria-pressed="tool==='수심 확인'" @click="tool='수심 확인';canvas?.focus()">지도에서 수심 확인</button>
                  <p role="status" class="measures" v-if="rainDiff.values[cursor]!==4">
                    <strong>선택 칸 수심</strong>
                    <span>A {{num(rainDiff.left[cursor]*100)}} cm</span>
                    <span>B {{num(rainDiff.right[cursor]*100)}} cm</span>
                    <span>B − A {{num((rainDiff.right[cursor]-rainDiff.left[cursor])*100)}} cm</span>
                  </p>
                  <p role="status" v-else>선택 칸 수심 비교 제외 · 건물 또는 결측</p>
                </template>
                <template v-if="routes&&tab==='경로'">
                  <h3>경로별 겹침 · {{name}}안</h3>
                  <p>최초 겹침은 전체 모의 기간의 2분 간격 표본 중 첫 시각입니다.</p>
                  <p v-for="(r,i) in routes" :key="i" class="measures">
                    <strong>경로 {{i+1}}</strong>
                    <span>최초 {{r.first}}</span>
                    <span>겹침 {{r.wet+r.dry?num(r.wet)+' m':'보류'}}</span>
                    <span>기준 미만 {{r.wet+r.dry?num(r.dry)+' m':'보류'}}</span>
                    <span>보류 {{num(r.unknown)}} m</span>
                    <span class="reasons">사유별 길이 · {{reasonText(r)}}</span>
                  </p>
                </template>
                <p>가상 강우 실험입니다. 실시간 교통과 관측 강우는 포함하지 않습니다.</p>
                <p v-if="tab==='경로'&&services?.traffic()">별도 조회한 교통정보는 {{services.traffic()}} 자료입니다. 선택 경로와 일치하는지는 확인되지 않았습니다.</p>
              </template>
            </template>
          </div>
          <div class="site-controls">
            <h3>공통 조건</h3>
            <div class="fields">
              <label>눈높이 m<input type="number" min="0" max="300" step="any" v-model.number="s.eye"></label>
              <label>목표 높이 m<input type="number" min="0" max="300" step="any" v-model.number="s.target"></label>
              <label>반경 m<input type="number" min="1" max="2000" v-model.number="s.radius"></label>
              <label>한국 시각<input type="time" :value="time(s.minute)" @change="s.minute=($event.target as HTMLInputElement).valueAsNumber/60000"></label>
              <label>분석일<input type="date" min="2000-01-01" max="2100-12-31" v-model="s.date"></label>
              <label>일조 간격<select v-model.number="s.interval"><option :value="10">10분</option><option :value="30">30분</option></select></label>
            </div>
            <template v-if="near">
              <h3>건물 배치와 불투수율</h3>
              <div class="fields">
                <div v-for="(p,i) in s.plan" :key="i" class="plan">
                  <strong>{{i?'B':'A'}}안 · {{p.line.length?'가상 1동':'배치 없음'}}</strong>
                  <label>높이 m<input :aria-label="(i?'B':'A')+'안 높이'" type="number" min="1" max="300" v-model.number="p.height"></label>
                  <label>불투수 %<input :aria-label="(i?'B':'A')+'안 불투수율'" type="number" min="0" max="100" v-model.number="p.paved"></label>
                  <button v-if="p.line.length" @click="s.plan[1-i].line=p.line.map(([x,y])=>[x,y])">{{i?'A':'B'}}안에 외곽 복사</button>
                  <button v-if="p.line.length" @click="p.line=[]">{{i?'B':'A'}}안 배치 지우기</button>
                </div>
              </div>
              <button @click="s.plan.reverse();active=1-active" :disabled="!!line.length">A·B 순서 바꾸기</button>
              <details :open="waterTab">
                <summary>가상 강우 · {{s.rain}} mm/h</summary>
                <div class="fields">
                  <label>강우 mm/h<input type="number" min="0" max="200" v-model.number="s.rain"></label>
                  <label>지속 시간<select v-model.number="s.duration"><option v-for="d in [30,60,120]" :key="d" :value="d">{{d}}분</option></select></label>
                  <label>배수 mm/h<input type="number" min="0" max="100" v-model.number="s.loss"></label>
                </div>
              </details>
            </template>
            <details :open="!!s.roads.length">
              <summary>필지 {{s.lots.length}}개 · 경로 {{s.roads.length}}개</summary>
              <p>지도에 직접 그리거나 현재 작업의 도형을 추가하세요. 원본 속성은 제외합니다.</p>
              <div class="fields" v-if="layers.length">
                <label>면 자료<select v-model.number="layer"><option v-for="(l,i) in layers" :key="i" :value="i">{{l.name}}</option></select></label>
                <label>행 번호<input type="number" min="1" v-model.number="row"></label>
                <button @click="useFeature()">필지 추가</button>
              </div>
              <div class="fields" v-if="near&&paths.length">
                <label>지도 경로 번호<input type="number" min="1" :max="paths.length" v-model.number="roadRow"></label>
                <button @click="useFeature(true)">경로 추가</button>
              </div>
              <label class="check" v-for="(road,i) in s.roads" :key="i"><input type="checkbox" v-model="road.ground">경로 {{i+1}} 전체 지상 구간 확인</label>
              <div class="tools"><button v-if="s.roads.length" @click="s.roads.pop()">마지막 경로 제거</button>
                <button v-if="s.lots.length" @click="s.lots.pop();selected=0">마지막 필지 제거</button></div>
            </details>
            <form @submit.prevent="ask">
              <label>{{name}}안에 질문<input aria-label="부지 질문" :disabled="waiting" maxlength="150" v-model="question" placeholder="그 건물만 3 m 낮추면?"></label>
              <div class="tools"><button :disabled="waiting||!question.trim()"><span v-if="waiting">해석 중</span><span v-else>조건 반영</span></button><button type="button" :disabled="waiting" @click="newQuestion">새 질문</button></div>
              <p v-if="suggestion">기기 AI의 제안입니다. 질문과 맞는지 확인하세요.</p>
              <button v-if="suggestion" type="button" @click="tab=suggestion;question='';info='도구를 선택했습니다. 조건을 확인하세요.'">{{suggestion}} 선택</button>
            </form>
            <details v-if="services">
              <summary>기기 AI · {{localAI||services.model()?'사용 중':'선택 사항'}}</summary>
              <label class="check" v-if="available"><input type="checkbox" v-model="localAI" :disabled="waiting">이 PC의 부지 모델 사용</label>
              <p v-if="available&&localAI">기본 해석으로 부족한 문장만 내 PC의 추론 서버로 보냅니다. 새 질문에서 꺼집니다.</p>
              <p>브라우저 모델은 기본 해석이 어려운 표현에서 도구만 고릅니다. Qwen3 약 397 MB를 받으며 질문과 위치는 보내지 않습니다.</p>
              <p role="status">{{services.status()}}</p>
              <button v-if="!services.model()" @click="services.enable()">모델 받기</button>
              <button v-if="services.model()||services.status()" @click="services.close()">기기 AI 끄기</button>
            </details>
            <button v-if="busy" class="go" @click="invalidate">계산 취소</button>
            <button v-else class="go" :disabled="!!line.length||waiting" @click="run()">두 안 계산</button>
            <p v-if="study&&info">{{info}}</p>
            <p role="status">{{busy?'계산 중':study?'계산 완료':info}}</p>
            <p v-if="error" role="alert">{{error}}</p>
            <p class="sub">{{caveat}}</p>
            <details><summary>다른 검토서 조건 불러오기</summary>
              <p>같은 좌표와 자료를 먼저 선택하세요. 공간자료가 포함된 ZIP을 선택하면 현재 조건을 교체하고 재계산합니다. 원본은 전송하지 않습니다.</p>
              <input aria-label="검토 조건 복원" type="file" accept=".zip" @change="openFile($event,true)">
            </details>
          </div>
        </div>
        <div v-if="study" class="results">
          <h3>두 안 비교 · B안에서 A안을 뺀 값</h3>
          <p>긴 가로선은 판단을 보류한 값입니다. 일조는 목표점 기준입니다. <span v-if="near">침수와 경로는 비가 시작된 뒤 {{frame*2}}분 기준입니다.</span><span v-else>광역 지형은 강우와 경로를 계산하지 않습니다.</span></p>
          <table>
            <thead><tr><th>지표</th><th>A안</th><th>B안</th><th>차이</th></tr></thead>
            <tbody><tr v-for="v in result" :key="v.title"><th scope="row">{{v.title}}</th><td>{{num(v.a)}}</td><td>{{num(v.b)}}</td><td>{{num(v.diff)}}</td></tr></tbody>
          </table>
          <h3>필지별 조망 변화</h3>
          <p>비교 불가 면적에는 반경 밖과 미확인 격자가 포함됩니다. 새로 가린 비율의 분모는 두 안 모두 확인된 면적입니다.</p>
          <div v-if="study.rows.length" class="site-scroll" tabindex="0">
            <table class="lots">
              <thead><tr><th>지도</th><th>전체 ㎡</th><th v-for="c in changes" :key="c">{{c}} ㎡</th><th>새로 가림 %</th></tr></thead>
              <tbody><tr v-for="(l,i) in study.rows" :key="l.id"><td><button :aria-pressed="selected===i" @click="selected=i;tab='비교';canvas?.focus()">{{l.id}}</button></td><td>{{num(l.total)}}</td><td v-for="(a,k) in l.areas" :key="k">{{num(a)}}</td><td>{{num(l.ratio)}}</td></tr></tbody>
            </table>
          </div>
          <p v-else>지도에서 검토 필지를 그리면 면적을 비교할 수 있습니다.</p>
          <h3>검토서와 재검수</h3>
          <p>ZIP에 인쇄용 HTML과 엑셀을 담습니다. 기본 자료에는 위치 좌표와 원본 속성을 넣지 않습니다.</p>
          <label class="check"><input v-model="spatial" type="checkbox" aria-label="공간자료 포함">공간자료 포함 · 중심 좌표, 배치, 선택 필지와 근거리 수심·경로 GeoPackage</label>
          <div class="tools">
            <button :disabled="saving" @click="exportStudy()"><Download/>검토 자료 저장</button>
            <label>검토 자료 재검수<input aria-label="검토 자료 재검수" type="file" accept=".zip" :disabled="saving" @change="openFile($event)"></label>
          </div>
        </div>
        <p role="status">{{saving?'검토 자료 처리 중':report}}</p>
        <p class="sub">{{credits}} · 입력 자료 {{site.version}}</p>
      </template>
    </div>
  </section>
</template>
<style scoped src="../../design/components/site/SitePanel.css"></style>
