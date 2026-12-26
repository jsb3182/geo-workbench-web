<script setup lang="ts">
import {computed,inject,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {ArrowUp,MapPin,MessageSquarePlus} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import type {XY} from '../../core/geo'
import {useBatchAge} from '../stats/useBatchAge'
import {batchTime} from '../../api/snapshot'
import {zones,type Zone,type Speeds} from '../../api/traffic'
import type {createRoadClient} from '../roads/roadClient'
import type {PlaceChoice,PlaceTrip} from '../map/placeChoice'
import type {ThemeCommand} from './themeCommand'
import {makePrompt} from './deviceDialogue'
import {entry,allowsModel,tabs,type Action} from '../site/ask'
import {siteInputs} from '../site/inputs'
import {available,localIntent} from '../site/localIntent'
import {checkMcp} from './dialogue'
import {facilityLimit} from './facilityIntent'
import {terrainPlan,type TerrainPlan} from './terrainChat'
import {quickMap,type StatsRequest} from './quickMap'
import FacilityRoadDialog from './FacilityRoadDialog.vue'
import {roadQuestion,roadChoice,routeRows,type RoadComparison,type RoadQuestion} from './facilityRoads'
import {freeQuestion} from './freeQuestion'
import {analysisMemory} from './analysisMemory'
import {useDeviceChat,mayNeedModel} from './useDeviceChat'
import {direction,sensitive,type Context,type Draft,type Layer,type Place,type Task,type Answer} from './chatPlan'
import type {CafeStat} from './cafeSiting'
import {roadRanking,type Facility} from './nearby'
import {analyze,distance,findPlace,namedPlace,names} from './chatAnalysis'
import type {Intent} from './parcelAnalysis'
import type {TerrainMode} from '../terrain/terrain'
import ParcelReview from './ParcelReview.vue'

const props=defineProps<{
  roads:ReturnType<typeof createRoadClient>,pickPlace:PlaceChoice,token:string,focus:()=>XY|undefined,
  features:Feature[],parcelIncomplete?:boolean,box:number[],active:boolean,sources:{name:string,features:Feature[]}[],
  applyTheme:(cmd:ThemeCommand)=>string
}>()
const emit=defineEmits<{draw:[data:Feature[]],privateRoute:[data:Feature[]],stats:[request:StatsRequest,report:(summary:string)=>void],reveal:[],locate:[],terrain:[mode:TerrainMode]}>()
type Message={query:string,text:string,screenStats?:boolean,roadComparison?:boolean,stats?:CafeStat[],source?:Facility|'응급실',terrain?:TerrainMode,survey?:TerrainPlan,speeds?:Speeds,route?:boolean,map?:boolean,retry?:boolean,suggestions?:string[]}
const question=ref(''),progress=ref(''),zone=ref<Zone>('seoul')
const demoHost=location.hostname==='jsb3182.github.io'
const messages=shallowRef<Message[]>([])
const memory=analysisMemory()
const localAI=inject(siteInputs)?.localAI??ref(false)
const {engine,offer,state,percent,loading,close,start,assist}=useDeviceChat()
const thinking=ref(false),proposal=ref(false)
const deviceLabel=computed(()=>engine.value?'기기 AI 끄기':'기기 AI 켜기')
const cancelLabel=computed(()=>thinking.value?'AI 답변 취소':progress.value.startsWith('장소')?'장소 검색 취소':'분석 취소')
function terrainLabel(mode:TerrainMode){
  if(mode==='relief')return '3D 지형 열기'
  if(mode==='contour')return '등고선 지도 열기'
  return typeof mode==='object'||tabs.some(t=>t===mode)?'부지 비교 분석 열기':'지형 분석 열기'
}
const latest=ref<HTMLElement>(),editor=ref<HTMLTextAreaElement>(),heading=ref<HTMLElement>()
const pending=shallowRef<{query:string,plan:Intent,checked:boolean,layer?:Layer,anchor?:Place}>()
const work=shallowRef<AbortController>()
const review=shallowRef<{query:string,plan:Task,checked:boolean,choose:boolean}>()
const draft=shallowRef<Draft>(),clarify=ref('')
const confirmFirst=ref(false),compare=ref(false),result=ref(''),warning=ref(''),locateQuery=ref('')
const statsPending=shallowRef<StatsRequest>()
function openStats(){
  const task=statsPending.value
  if(!task||!props.active)return
  statsPending.value=undefined
  clearRoad()
  let message:Message={query:task.query,screenStats:true,text:task.label+' · 통계지도에서 현재 화면 건수와 밀집도 격자를 확인하세요. 화면을 이동하면 다시 집계합니다.'}
  append(message)
  emit('stats',task,summary=>{
    if(messages.value.at(-1)!==message)return
    message={...message,text:task.label+' '+summary}
    messages.value=[...messages.value.slice(0,-1),message]
  })
}
const roadPending=shallowRef<RoadQuestion>()
const roadResult=shallowRef<RoadComparison>()
const chosenRoad=ref(0)
const deciding=computed(()=>!!(statsPending.value||roadPending.value||locateQuery.value||pending.value||review.value))
const askMethod=computed(()=>review.value?.choose&&review.value.plan.tool!=='theme'&&!review.value.plan.comparison)
const canCompare=computed(()=>!work.value&&!deciding.value&&!compare.value&&!draft.value)
const prompts={거리:'서울역에서 용산역까지 최단거리',반경:'여기 반경 500m',필지:'현재 화면 필지 수',교통:'서울역 주변 교통상황',좌표:'지도 중심 좌표'}
const suggestions={
  route:['직선으로는?','방향 바꾸기','거기 반경 500m'],
  line:['도로로는?','방향 바꾸기','거기 반경 500m'],
  buffer:['면적 합계','거기 좌표'],place:['거기 반경 500m','거기 주변 교통상황']
}
let context:Context={}
let lastMap:Feature[]|undefined
function append(message:Message,rows?:Feature[]){
  lastMap=rows
  messages.value=[...messages.value.slice(-5),message]
  nextTick(()=>{if(props.active)latest.value?.scrollIntoView({block:'nearest'})})
}
function clearRoad(){
  if(roadResult.value)emit('privateRoute',[])
  roadResult.value=undefined
}
function chooseRoad(i:number){
  const option=roadResult.value?.routes[i]
  if(!option)return
  chosenRoad.value=i
  emit('privateRoute',routeRows(option))
}
function showRoad(result:RoadComparison){
  clearRoad()
  roadResult.value=result
  chooseRoad(0)
}
function completeRoad(result:RoadComparison,radius:number,accuracy:number){
  const request=roadPending.value
  if(!request||!props.active)return
  roadPending.value=undefined
  memory.clear()
  context={}
  showRoad(result)
  const count=result.routes.length+result.unresolved.length
  const route=!!result.routes.length
  append({query:request.query,roadComparison:true,source:request.term,route,map:route,
    text:'반경 '+distance(radius)+' · 검색 '+count+'곳 · 경로 '+result.routes.length+'곳 · 위치 오차 약 '+accuracy+' m\n'+result.summary,
    suggestions:request.term==='병원'||request.term==='대피소'?
      ['내 위치 근처 '+request.term,request.term==='병원'?'내 위치 근처 대피소':'내 위치 근처 병원']:
      ['내 위치에서 차로 가장 가까운 '+request.term]})
  nextTick(()=>editor.value?.focus({preventScroll:true}))
}
function reveal(){
  if(lastMap)emit('draw',lastMap)
  emit('reveal')
}
function resetCheck(){
  compare.value=false
  result.value=''
  warning.value=''
}
function cancel(edit=false){
  if(askMethod.value)question.value=''
  if(edit)question.value=statsPending.value?.query??roadPending.value?.query??pending.value?.query??review.value?.query??locateQuery.value
  statsPending.value=undefined
  roadPending.value=undefined
  locateQuery.value=''
  pending.value=undefined
  review.value=undefined
  draft.value=undefined
  clarify.value=''
  resetCheck()
  nextTick(()=>{if(props.active)editor.value?.focus()})
}
function newChat(){
  clearRoad()
  localAI.value=false
  work.value?.abort()
  work.value=undefined
  progress.value=''
  messages.value=[]
  question.value=''
  context={}
  memory.clear()
  thinking.value=false
  proposal.value=false
  close()
  lastMap=undefined
  zone.value='seoul'
  cancel()
}
function confirmLocation(){
  if(!props.active||!locateQuery.value)return
  locateQuery.value=''
  emit('locate')
}
watch([()=>props.active,()=>props.token],([active,token],[,oldToken])=>{
  if(token!==oldToken)newChat()
  else if(!active){work.value?.abort();if(loading.value)close();cancel()}
},{flush:'sync'})
watch(compare,on=>{if(!on)resetCheck()})
onBeforeUnmount(()=>{work.value?.abort();memory.clear();close()})
function finish(text:string,location?:Place,layer?:Layer){
  if(!pending.value)return
  const {query,plan,checked}=pending.value
  if(layer)context={aggregate:{plan,layer,anchor:plan.place?location:undefined},previous:location?.point??context.previous}
  if(layer)memory.remember({})
  append({query,text:text+(checked&&layer?' · OpenMausBot 조건 일치':''),
    suggestions:layer?['필지 수','평균 면적','최대 면적','총 넓이']:undefined})
  cancel()
}
function environment(){
  return {focus:props.focus(),pickPlace:props.pickPlace,roads:props.roads,features:props.features,token:props.token,context,
    progress:(text:string)=>{progress.value=text}}
}
function find(name:string|undefined,signal:AbortSignal,purpose:string){
  return findPlace(environment(),name,signal,purpose)
}
function reviewTrip({points:[start,end]}:PlaceTrip){
  const a=namedPlace(start),b=namedPlace(end)
  proposal.value=false
  review.value={query:'관심 장소 비교',plan:{tool:'route',a:a.title,b:b.title,pair:[a,b],comparison:true},checked:false,choose:true}
  nextTick(()=>heading.value?.focus())
}
function siteModel(){
  const m=engine.value
  if(!m)return
  const choices=['visibility','shadow','sunshine','flooding','road','comparison','unsupported']
  const grammar='root ::= '+choices.map(t=>JSON.stringify(t)).join(' | ')
  const examples=[
    {query:'창 너머 경치가 트여 보일까',text:'visibility'},
    {query:'지금 빛을 가리는 부분은 어디야',text:'shadow'},
    {query:'하루 중 양지인 건 몇 시간이야',text:'sunshine'},
    {query:'빗물이 차오르는 구역을 알려 줘',text:'flooding'},
    {query:'출근길 도로가 잠기는 구간',text:'road'},
    {query:'두 설계 차이점',text:'comparison'}
  ]
  return async(q:string)=>{
    const label=await m.complete(makePrompt(q,examples,choices),AbortSignal.timeout(60000),{maxTokens:14,grammar})
    return tabs[choices.indexOf(label.trim())]??'거절'
  }
}
const age=useBatchAge()
function recentTraffic(){
  const speed=messages.value.slice().reverse().find(m=>m.speeds)?.speeds
  if(speed)return speed.area+' 권역, '+batchTime(speed.at)+' 수집 (한국 시간)'+(speed.previous?' 이전 수집본':'')+' '+age(speed.at,'flow')
}
defineExpose({canCompare,reviewTrip,siteModel,start,state,close,recentTraffic})

function openTerrain(message:Message){
  if(!props.active||!message.terrain||message!==messages.value.at(-1))return
  const plan=message.survey
  if(!plan)return emit('terrain',message.terrain)
  emit('terrain',{...plan,report(text,point){
    // 초기 지점의 값만 채팅에 전달한다. 닫힌 분석이나 지운 대화에는 결과를 쓰지 않는다.
    if(messages.value.at(-1)!==message)return
    if(point){
      context={previous:point}
      memory.remember(context)
    }
    const survey={...plan,point:point??plan.point}
    messages.value=[...messages.value.slice(0,-1),{...message,survey,text:plan.title+' · '+text,
      suggestions:point?['그럼 경사는?','같은 곳 3D 등고선','같은 곳 지형 단면']:undefined}]
  }})
}
function offerStudy(query:string,action:Action){
  const settings=[]
  if(action.minute!==undefined)settings.push(Math.floor(action.minute/60)+'시 '+action.minute%60+'분')
  if(action.rain!==undefined)settings.push('시간당 '+action.rain+' mm')
  if(action.radius!==undefined)settings.push('반경 '+action.radius+' m')
  const detail=settings.length?' · '+settings.join(', '):''
  const help=action.tab==='경로'?'경로를 그린 뒤 지상 구간을 확인하세요.':action.tab==='비교'?'A안과 B안의 조건을 정하세요.':'기존 건물은 분석 자료에서 선택하세요.'
  append({query,terrain:action,text:(action.suggested?'내 PC AI 제안 · ':'')+action.tab+detail+
    ' 분석을 열 수 있습니다. 지도 중심 위치를 확인하세요. '+help})
  question.value=''
}
function reportError(e:unknown){return e instanceof Error?e.message:'질문을 처리할 수 없습니다.'}
async function send(input=question.value,chosen?:Zone){
  const original=input.trim()
  if(!props.active||!original||work.value)return
  if(deciding.value){
    if(!askMethod.value)return
    const how=original.replace(/\s/g,'').replace(/[!?？.]+$/,'')
    question.value=''
    if(/^(?:취소|그만|됐어|아니)(?:할게|해줘|요)?$/.test(how))return cancel()
    if(/^(?:일?직선(?:거리)?)(?:으로|로)?(?:할게|해줘|알려줘|보여줘|요)?$/.test(how))return approve('line')
    if(/^(?:자동차|차|도로|도로최단거리|최단거리)(?:으로|로)?(?:할게|해줘|알려줘|보여줘|요)?$/.test(how))return approve('route')
    clarify.value='“직선”, “차로”, “취소” 중에서 선택해 주세요.'
    return
  }
  if(draft.value&&/^(?:취소|그만|됐어|처음부터)(?:할게|해줘|요)?[!.]*$/.test(original.replace(/\s/g,''))){
    question.value=''
    cancel()
    append({query:original,text:'추가 질문을 취소했습니다. 다른 질문을 입력하세요.'})
    return
  }
  const checked=compare.value&&!chosen
  if(sensitive(input)||checked&&sensitive(result.value)){
    question.value=''
    cancel()
    append({query:'입력 보호',text:'인증키나 연락처 등 민감한 정보가 포함된 입력은 기록하거나 전송하지 않습니다. 해당 부분을 빼고 다시 입력하세요.'})
    return
  }
  // 현재 지도 요청만 처리한다. 다른 지명을 지도 중심으로 임의 대체하지 않는다.
  if(!checked&&!chosen&&!draft.value){
    const lastMessage=messages.value.at(-1)
    const number=lastMessage?.roadComparison&&roadResult.value?roadChoice(original):undefined
    if(number!==undefined){
      if(!roadResult.value?.routes[number-1]){
        clarify.value='계산된 경로 목록에 있는 번호를 골라 주세요.'
        return
      }
      question.value=''
      chooseRoad(number-1)
      return
    }
    const request=terrainPlan(original,context.previous,lastMessage?.survey)
    if(request){
      question.value=''
      if('help' in request)append({query:original,text:request.help,suggestions:request.suggestions})
      else{
        const survey=request.plan
        const gap=survey.interval?' · 등고 간격 '+survey.interval+' m':''
        const location=survey.point?'':' 예제 지도는 서울시청에서 시작합니다.'
        append({query:original,terrain:survey.mode,survey,text:survey.title+gap+'\n지형 분석을 열면 30 m 격자에서 고도와 경사를 확인합니다.'+location})
      }
      return
    }
    const road=roadQuestion(original)
    if(road){
      clearRoad()
      question.value=''
      roadPending.value=road
      return
    }
    const limit=facilityLimit(original)
    if(limit&&'reply' in limit){
      question.value=''
      append({query:original,...limit.reply})
      return
    }
    const ranking=roadRanking(original,lastMessage?.map&&lastMessage.source?context.nearby:undefined)
    if(ranking){
      proposal.value=false
      question.value=''
      if('device' in ranking){
        clearRoad()
        roadPending.value=ranking.device
      }else if('help' in ranking)append({query:original,text:ranking.help})
      else{
        review.value={query:original,plan:ranking.plan,checked:false,choose:false}
        nextTick(()=>heading.value?.focus())
      }
      return
    }
    if(/^(?:그래서|그럼|그러면|방금|아까)?(?:총|모두)?몇(?:건|개|곳)(?:이었어|이야|이었지|이죠|이었나요|이었더라)요?[?？!]*$/.test(original.replace(/\s/g,''))){
      question.value=''
      if(lastMessage?.screenStats)append({query:original,screenStats:true,text:lastMessage.text})
      else append({query:original,text:'직전 통계가 없습니다. 집계할 자료를 먼저 알려 주세요.',suggestions:['사고 분포 보여줘','공사 통계']})
      return
    }
    const quick=quickMap(original,lastMessage?.screenStats)
    if(quick){
      proposal.value=false
      question.value=''
      if('help' in quick){
        append({query:original,text:quick.help,suggestions:quick.suggestions??['사고 분포 보여줘','공사 통계','필지 평균은?']})
        return
      }
      if('metric' in quick){pending.value={query:original,plan:quick.metric,checked:false};return}
      if('theme' in quick)review.value={query:original,plan:quick.theme,checked:false,choose:false}
      else statsPending.value=quick.stats
      await nextTick()
      heading.value?.focus()
      return
    }
    const last=lastMessage?.terrain
    try{
      const action=await entry(original,typeof last==='object'&&'tab' in last?last:undefined)
      if(action){offerStudy(original,action);return}
    }catch(e){
      append({query:original,text:reportError(e),retry:true})
      question.value=''
      return
    }

  }
  let answer:Answer|undefined
  proposal.value=false
  try{
    if(chosen)answer={query:original,plan:{tool:'traffic'}}
    else if(checked)answer={query:original,plan:checkMcp(original,result.value)}
    else if(draft.value)answer=freeQuestion(original,context,draft.value)
    else{
      let problem:unknown
      try{answer=memory.recall(original)??freeQuestion(original,context)}catch(e){problem=e}
      if(available&&localAI.value&&allowsModel(original)&&mayNeedModel(original,answer)){
        const request=new AbortController()
        work.value=request
        progress.value='이 PC에서 부지 분석 종류를 확인하고 있습니다.'
        try{
          const label=await localIntent(original,request.signal)
          if(work.value!==request||request.signal.aborted||!props.active||!localAI.value)return
          const tab=tabs.find(t=>t===label)
          if(tab){offerStudy(original,{tab,suggested:true});return}
          if(!answer)problem=Error('보이는 범위, 일조시간, 강우 또는 배치 중 비교할 대상을 알려주세요.')
        }finally{
          if(work.value===request){work.value=undefined;progress.value=''}
        }
      }
      if(engine.value&&mayNeedModel(original,answer)){
        const request=new AbortController()
        work.value=request
        thinking.value=true
        progress.value='기기 AI가 최근 대화와 질문을 해석하고 있습니다.'
        try{
          const suggestion=await assist(original,context,messages.value,request.signal)
          if(work.value!==request||request.signal.aborted||!props.active)return
          if(suggestion){
            answer=suggestion
            proposal.value='plan' in suggestion
          }
        }finally{
          if(work.value===request){
            work.value=undefined
            thinking.value=false
            progress.value=''
          }
        }
      }
      if(!answer)throw problem??Error('어떤 장소에서 무엇을 살펴볼까요?')
    }
  }catch(e){
    const text=reportError(e)
    if(checked){warning.value=text;return}
    if(draft.value){clarify.value=text;editor.value?.select();return}
    append({query:original,text,retry:true})
    question.value=''
    return
  }
  question.value=''
  clarify.value=''
  resetCheck()
  if('draft' in answer){
    draft.value=answer.draft
    await nextTick()
    editor.value?.focus()
    return
  }
  draft.value=undefined
  if('reply' in answer){
    append({query:original,...answer.reply})
    return
  }
  if('help' in answer){
    append({query:original,text:'장소와 좌표 찾기, 직선·도로 거리, 반경, 필지 집계, 교통 조회를 도와드려요. 2D 지도에서는 “지적도 켜줘”처럼 레이어를 바꿀 수 있습니다.',
      suggestions:['길찾기','여기 반경 500m','현재 화면 필지 수','주제도 목록 열어줘']})
    return
  }
  if('locate' in answer){
    locateQuery.value=original
    await nextTick()
    heading.value?.focus()
    return
  }
  const {query,plan,continued,assembled}=answer
  if('scope' in plan){
    const last=continued?context.aggregate:undefined
    pending.value={query,plan,checked,layer:last?.layer,anchor:last?.anchor}
    return
  }
  const choose=answer.choose??(!checked&&plan.tool==='route'&&!plan.pair&&!/도로|자동차|차로|차량|최단|길\s*찾|가는\s*길|→|->/.test(query))
  if(!chosen&&(checked||confirmFirst.value||choose||assembled||plan.tool==='theme'&&plan.opacity!==undefined)){
    review.value={query,plan,checked,choose}
    await nextTick()
    heading.value?.focus()
    return
  }
  await execute(query,plan,chosen)
}
async function approve(tool?:'line'|'route'){
  if(!review.value)return
  const {query,plan,checked}=review.value
  if(askMethod.value)question.value=''
  clarify.value=''
  review.value=undefined
  await execute(query,tool&&plan.tool!=='theme'?{...plan,tool}:plan,undefined,checked)
  editor.value?.focus()
}
async function execute(query:string,plan:Task,chosen?:Zone,checked=false){
  if(plan.tool==='area'&&props.parcelIncomplete){
    append({query,text:'일부 경계만 확인했습니다. 필지 검색에서 모든 지번의 경계를 확인한 뒤 면적 합계를 요청하세요.'})
    return
  }
  if(plan.tool==='theme'){
    try{append({query,text:props.applyTheme(plan),map:true})}
    catch(e){append({query,text:reportError(e),retry:true})}
    return
  }
  const request=new AbortController()
  work.value=request
  progress.value='장소와 분석 조건을 확인하고 있습니다.'
  try{
    const output=await analyze(environment(),plan,request.signal,checked,chosen)
    request.signal.throwIfAborted()
    if('points' in output)return reviewTrip(output)
    const {text,rows,route,speeds,retry}=output
    context=output.context
    if(!retry)memory.remember(plan.tool==='traffic'||plan.tool==='area'?{}:context)
    if(output.zone)zone.value=output.zone
    if(output.roadComparison){
      showRoad(output.roadComparison)
      append({query,text,roadComparison:true,source:output.source,route,map:route})
      return
    }
    if(rows){clearRoad();emit('draw',rows)}
    const replies=output.stats||context.nearby?output.suggestions:retry?['직선으로는?']:context.method?suggestions[context.method]:
      plan.tool==='buffer'?suggestions.buffer:rows?suggestions.place:undefined
    let next=''
    if(plan.nextDistance){
      const list=context.nearby,first=list?.items[0]
      if(!list||!first)next='\n후보를 찾을 수 없어 거리 계산을 중단했습니다.'
      else if(!list.uniqueNearest)next='\n가장 가까운 한 곳을 확정할 수 없습니다. 목록에서 후보를 직접 선택하세요.'
      else{
        const {center}=list
        review.value={query:'2단계 · 직선거리 순으로 가장 가까운 후보',checked:false,choose:false,
          plan:{tool:plan.nextDistance,a:center.title,b:first.title,pair:[center,first]}}
        nextTick(()=>heading.value?.focus())
      }
    }
    append({query,text:text+next+(checked&&!retry?'\nOpenMausBot 조건 일치':''),route,speeds,
      retry:retry&&!plan.comparison,map:!!rows,suggestions:replies,stats:output.stats,source:output.source},rows)
  }catch(e){
    if(work.value!==request)return
    if(request.signal.aborted||e instanceof DOMException&&e.name==='AbortError'){
      if(!plan.comparison)question.value=query
    }else append({query,text:reportError(e),retry:!plan.comparison})
  }finally{
    if(work.value===request){
      work.value=undefined
      progress.value=''
      if(props.active&&!deciding.value)nextTick(()=>editor.value?.focus())
    }
  }
}
</script>
<template>
  <section class="analyst" aria-label="공간분석 챗봇">
    <div class="chat-tools">
      <a href="./guides/chat/" target="_blank" rel="noopener">질문 예시</a>
      <button v-if="!deciding&&!work&&!compare&&!draft&&!loading" type="button" :aria-expanded="offer" @click="engine?close():offer=!offer">{{deviceLabel}}</button>
      <button v-if="messages.length||draft||work||question||deciding||compare||engine||loading||localAI" type="button" @click="newChat" title="이 대화와 입력을 지웁니다. 지도 결과와 파일은 유지됩니다."><MessageSquarePlus/>새 대화</button>
    </div>
    <details v-if="available&&!compare&&!deciding&&!draft" class="site-option">
      <summary>내 PC 부지 AI{{localAI?' · 사용 중':''}}</summary>
      <label><input type="checkbox" v-model="localAI" :disabled="!!work">이 PC의 부지 모델 사용</label>
      <small>기본 해석으로 부족한 문장만 이 PC의 추론 서버로 보냅니다. 추천을 확인한 뒤 분석을 여세요. 새 대화에서 꺼집니다.</small>
    </details>
    <section v-if="!compare&&!deciding&&(offer||engine||loading||state)" class="device" aria-label="기기 AI">
      <strong v-if="engine">Qwen3 · 이 기기에서 실행 중</strong>
      <strong v-else-if="offer">기기 AI로 대화하기</strong>
      <template v-if="offer">
        <p>Qwen3 모델 약 397 MB와 실행 파일을 내려받습니다. 기기에 따라 느리거나 메모리가 부족할 수 있습니다. Wi-Fi에서 시작하세요.</p>
        <p>최근 대화와 분석은 각각 6건까지 이 탭에서만 기억합니다. 새 대화를 누르면 기록이 지워지고 AI가 꺼집니다.</p>
        <div class="examples">
          <a v-if="demoHost" href="https://geo-workbench-33r.pages.dev/#chat" target="_blank" rel="noopener">운영 챗봇 열기</a>
          <button v-else class="primary" type="button" @click="start">모델 받기</button>
          <button type="button" @click="close">닫기</button>
        </div>
      </template>
      <small v-if="engine">일반 답변은 틀릴 수 있습니다. 최근 6건을 참고하며 제안한 분석은 확인 후 실행합니다.</small>
      <p role="status" v-if="state">{{state}}</p>
      <template v-if="loading">
        <progress :value="percent" max="100" aria-label="기기 AI 다운로드"/>
        <button type="button" @click="close">다운로드 취소</button>
      </template>
      <small v-if="offer||engine"><a href="./licenses/chat-model.txt" target="_blank" rel="noopener">모델과 실행 도구의 출처·라이선스</a></small>
    </section>
    <p v-if="!messages.length&&!draft&&!deciding">장소 이름만 적어도 됩니다. “여기”는 지도 중심, “거기”는 직전에 찾은 위치입니다.</p>
    <div v-if="!messages.length&&!draft&&!deciding&&!compare&&!progress" class="examples" aria-label="생활권 질문">
      <button v-for="q in ['주변 커피숍','카페 입지 분석','가까운 병원','가까운 대피소']" :key="q" @click="send(q)">{{q}}</button>
    </div>
    <div v-if="!messages.length&&!deciding&&!compare&&!draft" class="examples">
      <button v-for="s in ['내 위치 근처 병원','내 위치 근처 대피소','서울역에서 용산역까지 최단거리','여기 반경 500m','지도 중심 좌표','서울역 근처 카페','주변 교통상황','전체 1,000㎡ 이상 필지 수','지적도 켜줘','사고 분포 보여줘']" :key="s" :disabled="!!progress" @click="send(s)">{{s}}</button>
    </div>
    <div class="conversation" aria-live="polite">
      <article v-for="(m,i) in messages" :key="i">
        <strong>{{m.query}}</strong><p>{{m.text}}</p>
        <div v-if="m.roadComparison&&i===messages.length-1&&roadResult" class="road-results">
          <small>브이월드 명칭 검색 · 자동차 도로 연결점 사이의 최단거리입니다. 출발 지점과 시설에서 도로까지의 거리는 제외했습니다.</small>
          <small v-if="roadResult.routes.length" role="status">지도에 {{chosenRoad+1}}번 경로 표시 중<span v-if="roadResult.routes.length>1"> · 다른 번호를 누르거나 “2번 경로 보여줘”라고 입력하세요.</span></small>
          <ol v-if="roadResult.routes.length" aria-label="시설별 도로 최단거리">
            <li v-for="(item,n) in roadResult.routes" :key="n">
              <button class="road-choice" :disabled="deciding||!!progress" :aria-pressed="chosenRoad===n" @click="chooseRoad(n)">
                <span>{{n+1}}. {{item.title}}</span><b>도로 {{distance(item.path.meters)}}</b>
                <small v-if="item.detail">{{item.detail}}</small>
                <small>직선 {{distance(item.straight)}} · 도로까지 출발 {{item.path.startGap}} m / 도착 {{item.path.endGap}} m</small>
              </button>
            </li>
          </ol>
          <details v-if="roadResult.unresolved.length"><summary>비교 보류 {{roadResult.unresolved.length}}곳</summary>
            <p v-for="(item,n) in roadResult.unresolved" :key="n">{{item.title}} · {{item.reason}}</p>
          </details>
        </div>
        <table v-if="m.stats" class="cafe-stats">
          <caption>카페 분포와 가장 가까운 직선거리</caption>
          <thead><tr><th scope="col">비교 범위</th><th scope="col">카페</th><th scope="col">최단 직선</th></tr></thead>
          <tbody><tr v-for="(s,n) in m.stats" :key="n">
            <th scope="row">{{s.name}}</th><td>{{s.count}}곳</td><td>{{s.closest===undefined?'자료 없음':distance(s.closest)}}</td>
          </tr></tbody>
        </table>
        <small v-if="m.source==='응급실'" class="facility-note"><a href="https://www.e-gen.or.kr/egen/search_emergency_room.do" target="_blank" rel="noopener noreferrer">응급의료포털 응급실 찾기 (새 창)</a></small>
        <small v-if="m.source==='병원'" class="facility-note">진료·응급 수용 여부는 의료기관에 확인하세요. 긴급 상황은 119입니다.
          <a href="https://www.e-gen.or.kr/egen/search_hospital.do" target="_blank" rel="noopener noreferrer">응급의료포털 병원 찾기 (새 창)</a>
        </small>
        <small v-if="m.source==='대피소'" class="facility-note">재난 유형별 적합성·개방 여부는 확인되지 않습니다. 현장 안내를 따르세요.
          <a href="https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do" target="_blank" rel="noopener noreferrer">국민안전24 대피시설 (새 창)</a>
        </small>
        <small v-if="m.route">회전 제한과 교통 상황을 제외한 도로망 분석용입니다. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></small>
        <template v-if="m.speeds">
          <div v-for="r in m.speeds.items" :key="r.link" class="speed">
            <b>{{r.road}}</b><b>{{r.speed}} km/h</b>
            <small>{{r.time}} 수집 / 링크 {{r.link}}</small>
          </div>
          <small>국가교통정보센터<br>{{batchTime(m.speeds.at)}} 수집 (한국 시간) · {{m.speeds.previous?'이전 수집본':'저장된 자료'}} <strong v-if="age(m.speeds.at,'flow')">{{age(m.speeds.at,'flow')}}</strong></small>
        </template>
        <div v-if="m.map&&i===messages.length-1&&context.nearby?.items.length&&!deciding&&!compare&&!draft" class="near-list">
          <button v-for="(p,n) in context.nearby.items" :key="n" :disabled="!!progress" class="near-place" @click="send((n+1)+'번까지')">
            <span>{{n+1}}. {{p.title}}<small v-if="p.detail">{{p.detail}}</small></span>
            <b>{{distance(p.meters)}}</b>
          </button>
        </div>
        <div v-if="m.retry&&i===messages.length-1&&!deciding&&!compare&&!draft" class="examples">
          <button :disabled="!!progress" @click="question=m.query;editor?.focus()">질문 수정</button>
          <button v-for="(example,name) in prompts" :key="name" :disabled="!!progress" @click="question=example;editor?.focus()">{{name}} 예문</button>
        </div>
        <div v-if="i===messages.length-1&&!deciding&&!draft&&!compare&&!progress&&(m.map||m.suggestions||m.terrain)" class="examples next-actions">
          <button v-if="m.terrain" class="reveal" @click="openTerrain(m)">{{terrainLabel(m.terrain)}}</button>
          <button v-if="m.map" class="reveal" @click="m.roadComparison?(chooseRoad(chosenRoad),emit('reveal')):reveal()"><MapPin/>지도 보기</button>
          <button v-for="next in m.suggestions" :key="next" @click="send(next)">{{next}}</button>
        </div>
      </article>
      <p v-if="progress">{{progress}}</p>
      <button v-if="work" @click="work.abort()">{{cancelLabel}}</button>
    </div>
    <ParcelReview v-if="pending" v-bind="pending" :box="box" :find="find" :sources="sources"
      @cancel="cancel()" @edit="cancel(true)" @done="finish"/>
    <section v-if="statsPending" class="check" aria-label="통계지도 조건 확인" @keydown.esc.stop.prevent="cancel()">
      <strong tabindex="-1" ref="heading">{{statsPending.label}} · 현재 화면 통계</strong>
      <p>2D 통계지도에서 이 항목만 켜고 화면 안의 건수와 8 × 8 밀집도 격자를 표시합니다. 이동하면 다시 집계합니다.</p>
      <small v-if="statsPending.kind==='building'">{{token?'건물 조회 시 현재 화면 범위를 브이월드로 보냅니다.':'브이월드 지도를 먼저 연결하세요.'}}</small>
      <small v-else-if="statsPending.kind==='result'">현재 작업 결과를 이 기기에서 계산합니다. 예제 지도에는 가상 자료가 포함될 수 있습니다.</small>
      <small v-else>국가교통정보센터 수집본입니다. 수집 시각을 확인하세요. 실시간 정보는 제공하지 않습니다.</small>
      <div class="examples">
        <button class="primary" :disabled="statsPending.kind==='building'&&!token" @click="openStats">통계지도에서 분석</button>
        <button @click="cancel(true)">질문 수정</button><button @click="cancel()">취소</button>
      </div>
    </section>
    <FacilityRoadDialog v-if="roadPending" :question="roadPending" :roads="roads" :token="token" @cancel="cancel" @done="completeRoad"/>
    <section v-if="locateQuery" class="check" aria-label="내 위치 조회 확인" @keydown.esc.stop.prevent="cancel()">
      <strong tabindex="-1" ref="heading">이 기기의 위치를 확인할까요?</strong>
      <p>{{locateQuery}}</p>
      <p>확인하면 브라우저에 위치를 한 번 요청해 지도에 표시합니다. 좌표는 채팅에 남기지 않습니다.</p>
      <div class="examples">
        <button class="primary" @click="confirmLocation">내 위치 확인</button>
        <button @click="cancel(true)">질문 수정</button>
        <button @click="cancel()">취소</button>
      </div>
    </section>
    <section v-else-if="review" class="check" aria-label="공간분석 조건 확인">
      <strong tabindex="-1" ref="heading">{{review.plan.tool==='theme'?review.plan.label:review.choose?'어떤 거리를 볼까요?':review.plan.roadOrder?'시설별 도로거리 비교':review.plan.siting?'카페 입지 비교':review.plan.near?'주변 장소 찾기':names[review.plan.tool]}}</strong>
      <p>{{review.query}}</p>
      <small v-if="proposal">기기 AI 제안 · 대상과 범위를 확인하세요.</small>
      <p v-if="review.plan.tool==='theme'">2D 지도에서 선택한 레이어만 변경합니다. 표시는 브이월드에서 현재 화면 범위로 조회합니다.</p>
      <p v-else-if="review.plan.tool==='area'">지도 결과의 모든 면 · 중첩은 각각 계산</p>
      <p v-else>{{review.plan.a||'지도 중심'}}<template v-if="review.plan.b">{{review.plan.siting?' 비교 ':' → '}}{{review.plan.b}}</template><template v-if="review.plan.near"> · {{review.plan.near}}{{review.plan.oneOnly?' 한 곳만':''}}</template><span v-if="review.plan.radius" class="radius">반경 {{distance(review.plan.radius)}}</span></p>
      <small v-if="review.plan.tool!=='theme'&&review.plan.siting">{{review.plan.b?'두 기준점의 같은 반경을':'지도에서 네 방향으로 나눈 범위를'}} 카페 검색 건수로 비교합니다. 수익성을 예측하지 않습니다.</small>
      <small v-if="review.plan.tool!=='theme'&&review.plan.nextDistance">1단계 · 주변 검색 후 직선거리로 가장 가까운 한 곳을 확인합니다. 2단계 · {{names[review.plan.nextDistance]}} 계산 전에 다시 확인합니다.</small>
      <template v-if="review.plan.tool!=='theme'&&review.plan.roadOrder">
        <small v-if="review.plan.roadOrder==='previous'">직전 검색의 전체 후보 {{context.nearby?.roadSearch?.found.length}}곳을 비교합니다. 장소를 다시 조회하지 않습니다.</small>
        <small v-else>분석 실행을 누르면 검색 범위와 시설 종류를 브이월드로 보냅니다.</small>
        <small>직선 반경 안의 검색 후보를 자동차 도로 거리순으로 비교합니다. 90곳을 넘거나 검색이 불완전하면 순위를 매기지 않습니다.</small>
      </template>
      <small v-else-if="review.plan.tool!=='theme'&&review.plan.near">분석 실행을 누르면 검색 범위와 장소 종류를 브이월드로 보냅니다. 명칭 검색 결과 중 최대 1,000건을 직선거리로 비교합니다.</small>
      <small v-if="review.checked">OpenMausBot 조건 일치 · 원래 두 장소와 방향을 확인하세요.</small>
      <small v-if="review.plan.tool==='traffic'">가까운 도심의 저장 자료 · 지역 코드로 조회</small>
      <small v-if="review.plan.tool!=='theme'&&!review.plan.pair&&!review.plan.selected&&!review.plan.zone&&(review.plan.a||review.plan.b)">내장 지점 외의 장소명은 실행 시 브이월드에서 조회합니다.</small>
      <div class="examples">
        <template v-if="review.choose">
          <button class="primary" @click="approve('route')">도로 최단거리</button>
          <button @click="approve('line')">직선거리</button>
        </template>
        <button v-else class="primary" @click="approve()">분석 실행</button>
        <button v-if="review.plan.tool==='theme'||!review.plan.comparison" @click="cancel(true)">질문 수정</button>
        <button @click="cancel()">취소</button>
      </div>
    </section>
    <form ref="latest" v-show="!deciding||askMethod" @submit.prevent="send()" @keydown.esc="(draft||askMethod)&&cancel()">
      <section v-if="draft" class="follow" aria-label="추가 질문">
        <strong role="status">{{direction(draft)}}</strong>
        <p v-if="clarify" role="alert">{{clarify}}</p>
        <button type="button" @click="cancel()">추가 질문 취소</button>
      </section>
      <p v-if="!draft&&clarify" role="alert">{{clarify}}</p>
      <label for="analysis-query">공간분석 질문</label>
      <template v-if="compare">
        <small>도구에 넣은 질문과 결과 객체만 입력하세요. 설정 파일과 인증키는 제외하세요. <a href="./guides/chat/#openmausbot" target="_blank" rel="noopener">사용법</a></small>
        <label for="mcp-result">OpenMausBot 결과 JSON</label>
        <textarea id="mcp-result" v-model="result" rows="3" maxlength="2048" autocomplete="off" spellcheck="false" @input="warning=''"/>
        <p v-if="warning" role="alert">{{warning}}</p>
      </template>
      <div class="compose">
        <textarea ref="editor" id="analysis-query" v-model="question" @input="warning='';clarify=''" autocomplete="off" spellcheck="false" :disabled="!!progress" maxlength="160" :placeholder="askMethod?'직선, 차로 또는 취소':draft?.kind==='radius'?'예) 500m 또는 1km':draft?'예) 서울역':'장소명이나 궁금한 내용을 적어 보세요'" rows="2" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send()}}"/>
        <button aria-label="질문 보내기" :disabled="!question.trim()||!!progress||(compare&&!result.trim())"><ArrowUp/></button>
      </div>
      <div v-if="!deciding" class="options">
        <label><input type="checkbox" :disabled="!!progress||compare" :checked="confirmFirst||compare" @change="confirmFirst=!confirmFirst">실행 전 조건 확인</label>
        <label><input type="checkbox" :disabled="!!progress||!!draft" v-model="compare">OpenMausBot 결과 대조</label>
      </div>
    </form>
    <small>질문은 이 탭에서 해석합니다. 장소명과 주변 검색 범위는 브이월드에서 조회합니다. 교통은 지역 코드만 사용합니다. 첫 도로 분석 때 한국 도로망을 받습니다.</small>
    <template v-if="!deciding&&!compare&&!draft">
    <label class="select" for="traffic-zone">도심 교통소통</label>
    <div class="picker">
      <select id="traffic-zone" v-model="zone" aria-label="교통 조회 지역"><option v-for="(v,k) in zones" :key="k" :value="k">{{v[0]}}</option></select>
      <button :disabled="!!progress" @click="send(zones[zone][0]+' 교통소통',zone)">교통 조회</button>
    </div>
    <small><a href="https://www.its.go.kr/" target="_blank" rel="noopener">국가교통정보센터</a> / <a href="./guides/about/" target="_blank" rel="noopener">제작자와 출처</a></small>
    </template>
  </section>
</template>
<style scoped src="../../design/components/chat/SpatialChat.css"></style>
